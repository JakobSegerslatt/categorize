import axios from 'axios';

import { AppConfig } from './config';
import {
  CategorizationOutputError,
  CategorizationTaxonomyEntry,
  normalizeRestaurantExcludesFoodParent,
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

const taxonomyWithRestaurant: CategorizationTaxonomyEntry[] = [
  { key: 'food', displayNameSv: 'Mat', parentKey: null },
  { key: 'restaurant', displayNameSv: 'Restaurang', parentKey: null },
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
                      {
                        key: 'dairy',
                        svTranslation: 'Mejeri',
                        confidence: 0.99,
                      },
                      { key: 'food', svTranslation: 'Mat', confidence: 0.9 },
                    ],
                  },
                ],
              }),
            },
          },
        ],
      },
    });

    const result = await adapter.categorizeFromOcrText(
      'ICA receipt text',
      sampleTaxonomy,
    );

    expect(result.receipt.currency).toBe('SEK');
    expect(result.items[0]?.categories[0]?.svTranslation).toBe('Mejeri');
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);

    const body = mockedAxios.post.mock.calls[0]?.[1] as {
      messages: Array<{ role: string; content: string }>;
    };
    const systemContent =
      body.messages.find((m) => m.role === 'system')?.content ?? '';
    expect(systemContent).toContain('food: Mat');
    expect(systemContent).toContain('dairy: Mejeri');
    expect(systemContent).toContain('at least two categories');
    expect(systemContent).toContain('Restaurant / dining out');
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

describe('normalizeRestaurantExcludesFoodParent', () => {
  it('removes broad food parent when a restaurant-like category is present', () => {
    const parsed = normalizeRestaurantExcludesFoodParent(
      {
        receipt: {
          merchant_name: 'Café',
          purchase_date: '2026-05-07',
          currency: 'SEK',
          total_amount: 189,
        },
        items: [
          {
            name: 'Dagens lunch',
            quantity: 1,
            unit_price: 189,
            total_price: 189,
            categories: [
              {
                key: 'restaurant',
                svTranslation: 'Restaurang',
                confidence: 0.95,
              },
              { key: 'food', svTranslation: 'Mat', confidence: 0.8 },
            ],
          },
        ],
      },
      taxonomyWithRestaurant,
    );

    const keys =
      parsed.items[0]?.categories.map((c) => c.key.toLowerCase()) ?? [];
    expect(keys).not.toContain('food');
    expect(keys.length).toBeGreaterThanOrEqual(2);
  });

  it('does not remove food when no restaurant-like category is present', () => {
    const parsed = normalizeRestaurantExcludesFoodParent(
      {
        receipt: {
          merchant_name: 'ICA',
          purchase_date: '2026-05-07',
          currency: 'SEK',
          total_amount: 20,
        },
        items: [
          {
            name: 'Mjölk',
            quantity: 1,
            unit_price: 20,
            total_price: 20,
            categories: [
              { key: 'dairy', svTranslation: 'Mejeri', confidence: 0.99 },
              { key: 'food', svTranslation: 'Mat', confidence: 0.9 },
            ],
          },
        ],
      },
      taxonomyWithRestaurant,
    );

    const keys =
      parsed.items[0]?.categories.map((c) => c.key.toLowerCase()) ?? [];
    expect(keys).toContain('food');
    expect(keys).toContain('dairy');
  });
});
