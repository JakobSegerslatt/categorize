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

export interface CategorizationAdapter {
  categorizeFromOcrText(rawOcrText: string): Promise<LlmCategorizationResponseDto>;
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

function buildUserMessage(rawOcrText: string): string {
  return [
    'Infer merchant, purchase date (YYYY-MM-DD), totals in SEK, and line items from this Swedish receipt OCR.',
    'Use taxonomy category keys aligned with seeded categories where possible.',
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

  async categorizeFromOcrText(rawOcrText: string): Promise<LlmCategorizationResponseDto> {
    if (!this.config.OPENROUTER_API_KEY) {
      throw new Error('OPENROUTER_API_KEY is not configured');
    }

    const payloads = [
      {
        model: this.config.OPENROUTER_MODEL,
        temperature: 0.2,
      },
      {
        model: this.config.OPENROUTER_MODEL,
        temperature: 0,
      },
    ];

    let lastError: unknown = null;
    let sawOutputError = false;
    logger.info('Categorization request started', {
      provider: 'openrouter',
      model: this.config.OPENROUTER_MODEL,
    });

    for (let attempt = 0; attempt < payloads.length; attempt += 1) {
      try {
        const response = await axios.post(
          'https://openrouter.ai/api/v1/chat/completions',
          {
            ...payloads[attempt],
            messages: [
              {
                role: 'system',
                content:
                  'You categorize Swedish receipt OCR into structured expense data. Infer missing fields reasonably from context.',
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
        lastError = error;
        if (
          error instanceof z.ZodError ||
          error instanceof SyntaxError ||
          (error instanceof Error && error.name === 'ZodError')
        ) {
          sawOutputError = true;
        }
        logger.warn('OpenRouter categorization attempt failed', {
          attempt: attempt + 1,
          error: toOpenRouterErrorMeta(error),
        });
      }
    }
    const details = lastError instanceof Error ? lastError.message : 'Unknown error';
    if (sawOutputError) {
      throw new CategorizationOutputError(`OpenRouter returned invalid categorization payload: ${details}`);
    }
    throw new CategorizationUnavailableError(`OpenRouter categorization failed after retries: ${details}`);
  }
}
