import axios from 'axios';

import { AppConfig } from './config';
import {
  CategorizationOutputError,
  OpenRouterCategorizationAdapter,
} from './categorization';

jest.mock('axios');

const mockedAxios = axios as jest.Mocked<typeof axios>;

const baseConfig: AppConfig = {
  NODE_ENV: 'test',
  PORT: 3333,
  DATABASE_URL:
    'postgresql://postgres:postgres@localhost:5432/categorize?schema=public',
  AUTH_JWT_SECRET: 'dev-only-change-this-secret',
  AUTH_TOKEN_ISSUER: 'categorize-api',
  AUTH_TOKEN_AUDIENCE: 'categorize-client',
  AUTH_DEMO_EMAIL: 'demo@categorize.local',
  AUTH_DEMO_PASSWORD: 'demo123',
  OPENROUTER_API_KEY: 'test-key',
  OPENROUTER_MODEL: '~openai/gpt-mini-latest',
};

describe('OpenRouterCategorizationAdapter', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('retries when first response is malformed JSON', async () => {
    const adapter = new OpenRouterCategorizationAdapter(baseConfig);

    mockedAxios.post
      .mockResolvedValueOnce({
        data: { choices: [{ message: { content: '{not-valid-json' } }] },
      })
      .mockResolvedValueOnce({
        data: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  receipt: {
                    merchant_name: 'ICA',
                    purchase_date: '2026-05-07',
                    currency: 'SEK',
                    total_amount: 100,
                  },
                  items: [
                    {
                      name: 'Mjolk',
                      quantity: 1,
                      unit_price: 20,
                      total_price: 20,
                      categories: [{ key: 'food', confidence: 0.99 }],
                    },
                  ],
                }),
              },
            },
          ],
        },
      });

    const result = await adapter.categorizeFromOcrText('ICA receipt text');

    expect(result.receipt.currency).toBe('SEK');
    expect(mockedAxios.post).toHaveBeenCalledTimes(2);
  });

  it('fails after retries when payload cannot be validated', async () => {
    const adapter = new OpenRouterCategorizationAdapter(baseConfig);

    mockedAxios.post.mockResolvedValue({
      data: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                receipt: { merchant_name: 'ICA' },
                items: [],
              }),
            },
          },
        ],
      },
    });

    await expect(adapter.categorizeFromOcrText('bad payload')).rejects.toThrow(
      CategorizationOutputError,
    );
    expect(mockedAxios.post).toHaveBeenCalledTimes(2);
  });
});
