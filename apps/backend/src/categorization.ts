import axios from 'axios';
import { z } from 'zod';
import {
  LlmCategorizationResponseDto,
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
      })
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

function formatTaxonomyForPrompt(taxonomy: CategorizationTaxonomyEntry[]): string {
  if (taxonomy.length === 0) {
    return '(No categories are defined yet; invent sensible slug keys and Swedish labels as needed.)';
  }
  return taxonomy
    .map((row) => {
      const parent =
        row.parentKey === null ? 'top-level' : `under parent key "${row.parentKey}"`;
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
        }
      );

      const parsedCompletion = OpenRouterCompletionSchema.parse(response.data);
      const rawContent = parsedCompletion.choices[0].message.content;
      const json = normalizeMessageContent(rawContent);
      const parsed = parseLlmCategorizationResponse(json);
      logger.info('Categorization request completed', {
        provider: 'openrouter',
        model: this.config.OPENROUTER_MODEL,
        items: parsed.items.length,
      });
      return parsed;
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
        throw new CategorizationOutputError(`OpenRouter returned invalid categorization payload: ${details}`);
      }
      throw new CategorizationUnavailableError(`OpenRouter categorization failed: ${details}`);
    }
  }
}
