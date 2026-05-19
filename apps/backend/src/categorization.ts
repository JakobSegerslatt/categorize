import axios from 'axios';
import { z } from 'zod';
import {
  LlmCategorizationResponseDto,
  LlmCategoryAssignmentDto,
  parseLlmCategorizationResponse,
} from 'shared-types';

import { AppConfig } from './config';
import { logger } from './logger';
import { receiptCategorizationJsonSchema } from './openrouter-receipt-schema';

const OpenRouterCompletionSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.unknown(),
        }),
      }),
    )
    .min(1),
});

/** OpenRouter structured outputs: schema is enforced via API, not prose in the prompt. */
const structuredResponseFormat = {
  type: 'json_schema' as const,
  json_schema: {
    name: 'receipt_categorization',
    strict: true,
    schema: receiptCategorizationJsonSchema,
  },
};

export type CategorizationTaxonomyEntry = {
  key: string;
  displayNameSv: string;
  parentKey: string | null;
};

export interface CategorizationAdapter {
  categorizeFromOcrText(
    rawOcrText: string,
    taxonomy: CategorizationTaxonomyEntry[],
  ): Promise<LlmCategorizationResponseDto>;
}

export class CategorizationOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CategorizationOutputError';
  }
}

export class CategorizationUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CategorizationUnavailableError';
  }
}

function toOpenRouterErrorMeta(error: unknown): Record<string, unknown> {
  if (axios.isAxiosError(error)) {
    return {
      type: 'axios_error',
      message: error.message,
      code: error.code,
      status: error.response?.status,
      statusText: error.response?.statusText,
      responseData: error.response?.data,
    };
  }

  if (error instanceof Error) {
    return {
      type: 'error',
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }

  return {
    type: 'unknown',
    value: error,
  };
}

/** Dining-out slugs and common typos; also extended via taxonomy labels below. */
const RESTAURANT_KEY_RE = /^(restaurant|restaurang|resturang)$/i;

/** Broad retail grocery “food parent” slugs to drop when dining-out applies. */
const FOOD_PARENT_KEY_RE = /^(food|mat)$/i;

function collectRestaurantKeysLower(
  taxonomy: CategorizationTaxonomyEntry[],
): Set<string> {
  const set = new Set<string>();
  for (const row of taxonomy) {
    const kl = row.key.toLowerCase();
    if (RESTAURANT_KEY_RE.test(kl)) set.add(kl);
    if (/restaurang|restaurant/i.test(row.displayNameSv)) set.add(kl);
  }
  return set;
}

function collectFoodParentKeysLower(
  taxonomy: CategorizationTaxonomyEntry[],
): Set<string> {
  const set = new Set<string>();
  for (const row of taxonomy) {
    const kl = row.key.toLowerCase();
    if (FOOD_PARENT_KEY_RE.test(kl)) set.add(kl);
    if (
      row.parentKey === null &&
      row.displayNameSv.trim().toLowerCase() === 'mat'
    ) {
      set.add(kl);
    }
  }
  return set;
}

function itemHasRestaurantLikeAssignment(
  categories: LlmCategoryAssignmentDto[],
  taxonomyRestaurantKeysLower: Set<string>,
): boolean {
  return categories.some((c) => {
    const kl = c.key.toLowerCase();
    return RESTAURANT_KEY_RE.test(kl) || taxonomyRestaurantKeysLower.has(kl);
  });
}

function isFoodParentAssignment(
  key: string,
  taxonomyFoodParentKeysLower: Set<string>,
): boolean {
  const kl = key.toLowerCase();
  return FOOD_PARENT_KEY_RE.test(kl) || taxonomyFoodParentKeysLower.has(kl);
}

function dedupeCategoriesByKey(
  categories: LlmCategoryAssignmentDto[],
): LlmCategoryAssignmentDto[] {
  const byKeyLower = new Map<string, LlmCategoryAssignmentDto>();
  for (const c of categories) {
    const kl = c.key.toLowerCase();
    const existing = byKeyLower.get(kl);
    if (!existing || c.confidence > existing.confidence) {
      byKeyLower.set(kl, c);
    }
  }
  return [...byKeyLower.values()];
}

function pickFallbackSecondCategory(
  taxonomy: CategorizationTaxonomyEntry[],
  excludeKeysLower: Set<string>,
): LlmCategoryAssignmentDto | null {
  const topLevel = taxonomy.filter(
    (row) =>
      row.parentKey === null && !excludeKeysLower.has(row.key.toLowerCase()),
  );
  const row =
    topLevel[0] ??
    taxonomy.find((t) => !excludeKeysLower.has(t.key.toLowerCase()));
  if (!row) {
    return null;
  }
  return {
    key: row.key,
    svTranslation: row.displayNameSv,
    confidence: 0.55,
  };
}

/**
 * Restaurant / dining-out is mutually exclusive with the broad retail “food” parent (Mat).
 * Keeps at least two categories per line when the schema requires it.
 */
export function normalizeRestaurantExcludesFoodParent(
  parsed: LlmCategorizationResponseDto,
  taxonomy: CategorizationTaxonomyEntry[],
): LlmCategorizationResponseDto {
  const restaurantKeysLower = collectRestaurantKeysLower(taxonomy);
  const foodParentKeysLower = collectFoodParentKeysLower(taxonomy);

  const items = parsed.items.map((item) => {
    if (
      !itemHasRestaurantLikeAssignment(item.categories, restaurantKeysLower)
    ) {
      return item;
    }

    let categories = item.categories.filter(
      (c) => !isFoodParentAssignment(c.key, foodParentKeysLower),
    );
    categories = dedupeCategoriesByKey(categories);

    if (categories.length < 2) {
      const excludeLower = new Set(categories.map((c) => c.key.toLowerCase()));
      for (const kl of foodParentKeysLower) {
        excludeLower.add(kl);
      }
      let fallback = pickFallbackSecondCategory(taxonomy, excludeLower);
      if (!fallback) {
        fallback = {
          key: 'other',
          svTranslation: 'Övrigt',
          confidence: 0.45,
        };
      }
      categories = [...categories, fallback];
    }

    return { ...item, categories };
  });

  return { ...parsed, items };
}

function formatTaxonomyForPrompt(
  taxonomy: CategorizationTaxonomyEntry[],
): string {
  if (taxonomy.length === 0) {
    return '(No categories are defined yet; invent sensible slug keys and Swedish labels as needed.)';
  }
  return taxonomy
    .map((row) => {
      const parent =
        row.parentKey === null
          ? 'top-level'
          : `under parent key "${row.parentKey}"`;
      return `- ${row.key}: ${row.displayNameSv} (${parent})`;
    })
    .join('\n');
}

function buildSystemPrompt(taxonomy: CategorizationTaxonomyEntry[]): string {
  return [
    'You categorize Swedish receipt OCR into structured expense data. Infer missing receipt fields reasonably from context.',
    '',
    'Known category taxonomy (strongly prefer these keys when they fit the line item; you may invent new ASCII-like slug keys with accurate Swedish labels when nothing fits):',
    formatTaxonomyForPrompt(taxonomy),
    '',
    'Every line item must have at least two categories (minimum two objects in the categories array). When only one label strongly fits, add a second broader or complementary taxonomy key (e.g. a parent department or related aisle) with honest confidence.',
    'When several taxonomy keys fit the same line item, include them all; the response schema requires at least two categories per item.',
    '',
    'Edge cases:',
    '- Alcoholic beverages: include both the general alcohol category (e.g. Alcohol / alcohol per taxonomy) and a specific beverage type when inferable—beer, cider, liquor, wine, champagne, spirits, etc.—using the closest taxonomy keys.',
    '- Wine: include both the general wine category (e.g. Vin / vin per taxonomy) and a specific wine type when inferable—red, white, rose, sparkling, etc.—using the closest taxonomy keys.',
    '- Protein-based foods: include both the general protein category (e.g. Protein / protein per taxonomy) and the specific protein source when inferable—meat, fish, poultry, eggs, shellfish, etc.—using the closest taxonomy keys.',
    '- Diet or quality modifiers: when the taxonomy has keys for organic (e.g. ekologisk, KRAV), gluten-free, lactose-free, or vegan, pair them with the underlying product category—not the modifier alone.',
    '- Non-alcoholic drinks: prefer a broad drink category plus a specific type when inferable—soft drink, juice, still or sparkling water, coffee, tea.',
    '- Plant-based dairy alternatives (e.g. havremjölk, växtbaserat): categorize by what the product is (beverage, spread, etc.) and avoid labeling as cow dairy when the line clearly indicates plant-based.',
    '- Snacks and bakery: chips, nuts, candy—snack/salty/sweet plus a more specific category when the taxonomy supports it; bread, buns, pastries—bakery/grains plus bread vs pastry/fika/dessert when inferable.',
    '- Cross-aisle boundaries: personal hygiene vs household cleaning; vitamins and supplements vs pharmacy/medicines; pet food separate from human food when the taxonomy distinguishes them.',
    '- Non-food lines: bags, batteries, household paper—household/misc keys when available; gift cards, deposit (pant), service or bag fees—use misc/service/deposit-like keys, not food parents.',
    '- Restaurant / dining out (restaurant, restaurang, menu meals on premises): use the taxonomy’s restaurant or dining-out key when it fits. Do not also assign the broad retail grocery food parent (e.g. food / Mat when that denotes supermarket groceries). For the required second category, pick something else that fits—drinks with the meal, service, entertainment, tips, or another taxonomy key that is not that grocery food parent.',
    '- Weak or generic OCR (e.g. very short text, internal PLU codes): still output at least two categories when possible—a broad parent or department plus the best specific guess; use lower confidence for the weaker label; avoid inventing a highly specific subtype when the description does not support it.',
    '',
    'For every category on every line item you must output key, svTranslation (Swedish display name), and confidence.',
  ].join('\n');
}

function buildUserMessage(rawOcrText: string): string {
  return [
    'Infer merchant, purchase date (YYYY-MM-DD), totals in SEK, and line items from this Swedish receipt OCR.',
    '',
    rawOcrText.trim(),
  ].join('\n');
}

function normalizeMessageContent(content: unknown): unknown {
  if (typeof content !== 'string') {
    return content;
  }
  const trimmed = content.trim();
  const codeFenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = codeFenceMatch ? codeFenceMatch[1] : trimmed;
  return JSON.parse(candidate);
}

export class OpenRouterCategorizationAdapter implements CategorizationAdapter {
  constructor(private readonly config: AppConfig) {}

  async categorizeFromOcrText(
    rawOcrText: string,
    taxonomy: CategorizationTaxonomyEntry[],
  ): Promise<LlmCategorizationResponseDto> {
    if (!this.config.OPENROUTER_API_KEY) {
      throw new Error('OPENROUTER_API_KEY is not configured');
    }

    let sawOutputError = false;
    logger.info('Categorization request started', {
      provider: 'openrouter',
      model: this.config.OPENROUTER_MODEL,
    });

    try {
      const response = await axios.post(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          model: this.config.OPENROUTER_MODEL,
          temperature: 0.2,
          messages: [
            {
              role: 'system',
              content: buildSystemPrompt(taxonomy),
            },
            { role: 'user', content: buildUserMessage(rawOcrText) },
          ],
          response_format: structuredResponseFormat,
        },
        {
          headers: {
            Authorization: `Bearer ${this.config.OPENROUTER_API_KEY}`,
            'Content-Type': 'application/json',
          },
          timeout: 30_000,
        },
      );

      const parsedCompletion = OpenRouterCompletionSchema.parse(response.data);
      const rawContent = parsedCompletion.choices[0].message.content;
      const json = normalizeMessageContent(rawContent);
      const parsed = parseLlmCategorizationResponse(json);
      const normalized = normalizeRestaurantExcludesFoodParent(
        parsed,
        taxonomy,
      );
      logger.info('Categorization request completed', {
        provider: 'openrouter',
        model: this.config.OPENROUTER_MODEL,
        items: normalized.items.length,
      });
      return normalized;
    } catch (error) {
      if (
        error instanceof z.ZodError ||
        error instanceof SyntaxError ||
        (error instanceof Error && error.name === 'ZodError')
      ) {
        sawOutputError = true;
      }
      logger.warn('OpenRouter categorization request failed', {
        error: toOpenRouterErrorMeta(error),
      });

      const details = error instanceof Error ? error.message : 'Unknown error';
      if (sawOutputError) {
        throw new CategorizationOutputError(
          `OpenRouter returned invalid categorization payload: ${details}`,
        );
      }
      throw new CategorizationUnavailableError(
        `OpenRouter categorization failed: ${details}`,
      );
    }
  }
}
