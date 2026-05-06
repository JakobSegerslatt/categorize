import {
  parseDashboardQuery,
  parseReceipt,
  parseReceiptIngestionPayload,
  ReceiptSchema,
} from './shared-types';

describe('shared-types schemas', () => {
  it('parses a valid receipt with defaults', () => {
    const parsed = parseReceipt({
      userId: 'user-1',
      merchantName: 'ICA Supermarket',
      purchaseDate: '2026-05-06',
      currency: 'SEK',
      totalAmount: 199.5,
    });

    expect(parsed.status).toBe('uploaded');
    expect(parsed.items).toEqual([]);
  });

  it('rejects invalid category confidence', () => {
    expect(() =>
      parseReceiptIngestionPayload({
        receipt: {
          userId: 'user-1',
          merchantName: 'ICA',
          purchaseDate: '2026-05-06',
          currency: 'SEK',
          totalAmount: 100,
          status: 'uploaded',
        },
        items: [
          {
            name: 'Milk',
            quantity: 1,
            unitPrice: 20,
            totalPrice: 20,
            categories: [{ key: 'food', confidence: 1.5 }],
          },
        ],
      })
    ).toThrow();
  });

  it('parses dashboard defaults and validates year bounds', () => {
    const parsed = parseDashboardQuery({
      year: 2026,
    });

    expect(parsed.interval).toBe('monthly');
    expect(parsed.mode).toBe('amount');
    expect(parsed.view).toBe('category');
    expect(() => parseDashboardQuery({ year: 1800 })).toThrow();
  });

  it('enforces SEK currency for MVP', () => {
    expect(() =>
      ReceiptSchema.parse({
        userId: 'user-1',
        merchantName: 'ICA',
        purchaseDate: '2026-05-06',
        currency: 'EUR',
        totalAmount: 149,
      })
    ).toThrow();
  });
});
