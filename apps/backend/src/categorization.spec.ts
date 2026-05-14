import axios from 'axios';

import { AppConfig } from './config';
import {
  CategorizationOutputError,
  CategorizationTaxonomyEntry,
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
  OPENROUTER_MODEL: 'openrouter/auto',
};

const sampleTaxonomy: CategorizationTaxonomyEntry[] = [
  { key: 'food', displayNameSv: 'Mat', parentKey: null },
  { key: 'dairy', displayNameSv: 'Mejeri', parentKey: 'food' },
];

describe('OpenRouterCategorizationAdapter', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('parses structured completion including category Swedish labels', async () => {
    const adapter = new OpenRouterCategorizationAdapter(baseConfig);

    mockedAxios.post.mockResolvedValue({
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
                  location: 'Stockholm',
                },
                items: [
                  {
                    name: 'Mjolk',
                    quantity: 1,
                    unit_price: 20,
                    total_price: 20,
                    categories: [
                      { key: 'dairy', svTranslation: 'Mejeri', confidence: 0.99 },
                    ],
                  },
                ],
              }),
            },
          },
        ],
      },
    });

    const result = await adapter.categorizeFromOcrText('ICA receipt text', sampleTaxonomy);

    expect(result.receipt.currency).toBe('SEK');
    expect(result.items[0]?.categories[0]?.svTranslation).toBe('Mejeri');
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);

    const body = mockedAxios.post.mock.calls[0]?.[1] as {
      messages: Array<{ role: string; content: string }>;
    };
    const systemContent = body.messages.find((m) => m.role === 'system')?.content ?? '';
    expect(systemContent).toContain('food: Mat');
    expect(systemContent).toContain('dairy: Mejeri');
  });

  it('fails when payload cannot be validated', async () => {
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

    await expect(
      adapter.categorizeFromOcrText('bad payload', sampleTaxonomy),
    ).rejects.toThrow(CategorizationOutputError);
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
  });
});
