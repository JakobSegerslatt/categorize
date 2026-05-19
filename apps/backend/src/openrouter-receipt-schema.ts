/**
 * JSON Schema for OpenRouter `response_format.type: json_schema` (structured outputs).
 * Must stay aligned with `LlmCategorizationResponseSchema` in shared-types.
 * @see https://openrouter.ai/docs/guides/features/structured-outputs
 */
export const receiptCategorizationJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    receipt: {
      type: 'object',
      additionalProperties: false,
      properties: {
        merchant_name: {
          type: 'string',
          description: 'Merchant or store name from the receipt.',
        },
        purchase_date: {
          type: 'string',
          format: 'date',
          description: 'Receipt date as YYYY-MM-DD.',
        },
        currency: {
          type: 'string',
          enum: ['SEK'],
          description: 'Currency code; MVP uses Swedish kronor only.',
        },
        total_amount: {
          type: 'number',
          minimum: 0,
          description: 'Total receipt amount in SEK.',
        },
        location: {
          type: 'string',
          description: 'Optional location or branch name.',
        },
      },
      required: [
        'merchant_name',
        'purchase_date',
        'currency',
        'total_amount',
        'location',
      ],
    },
    items: {
      type: 'array',
      description: 'Line items extracted from the receipt.',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: {
            type: 'string',
            description: 'Item description or product name.',
          },
          quantity: {
            type: 'number',
            exclusiveMinimum: 0,
            description: 'Quantity purchased (positive).',
          },
          unit_price: {
            type: 'number',
            minimum: 0,
            description: 'Unit price in SEK.',
          },
          total_price: {
            type: 'number',
            minimum: 0,
            description: 'Line total in SEK.',
          },
          categories: {
            type: 'array',
            minItems: 2,
            description:
              'At least two categories per item with confidence 0–1.',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                key: {
                  type: 'string',
                  description:
                    'Stable category key (prefer keys from the system taxonomy; invent new slug keys only when needed).',
                },
                svTranslation: {
                  type: 'string',
                  description:
                    'Swedish display label for this category key (required for every assignment).',
                },
                confidence: {
                  type: 'number',
                  minimum: 0,
                  maximum: 1,
                  description: 'Model confidence for this category.',
                },
              },
              required: ['key', 'svTranslation', 'confidence'],
            },
          },
        },
        required: [
          'name',
          'quantity',
          'unit_price',
          'total_price',
          'categories',
        ],
      },
    },
  },
  required: ['receipt', 'items'],
} as const;
