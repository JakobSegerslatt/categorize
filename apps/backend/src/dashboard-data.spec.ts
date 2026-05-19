import {
  buildDashboardResponse,
  parseDashboardRequestQuery,
  type DashboardCategoryStackedDto,
} from './dashboard-data';

type FakeRow = {
  id: string;
  totalPrice: { toNumber(): number };
  receipt: {
    id: string;
    merchantName: string | null;
    purchasedAt: Date | null;
  };
  categories: Array<{
    confidence: unknown;
    category: {
      key: string;
      displayNameSv: string;
      parent: { key: string; displayNameSv: string } | null;
    };
  }>;
};

function row(
  id: string,
  amount: number,
  receiptId: string,
  purchasedAt: string,
  categories: Array<{
    key: string;
    displayNameSv: string;
    parent?: { key: string; displayNameSv: string } | null;
  }>,
): FakeRow {
  const purchased = new Date(`${purchasedAt}T12:00:00.000Z`);
  return {
    id,
    totalPrice: { toNumber: () => amount },
    receipt: {
      id: receiptId,
      merchantName: `Merchant ${receiptId}`,
      purchasedAt: purchased,
    },
    categories: categories.map((cat) => ({
      confidence: 1,
      category: {
        key: cat.key,
        displayNameSv: cat.displayNameSv,
        parent: cat.parent ?? null,
      },
    })),
  };
}

describe('dashboard-data', () => {
  const rows: FakeRow[] = [
    row('1', 100, 'r1', '2026-01-10', [{ key: 'food', displayNameSv: 'Mat' }]),
    row('2', 50, 'r2', '2026-01-17', [
      { key: 'transport', displayNameSv: 'Transport' },
    ]),
    row('3', 150, 'r3', '2026-02-03', [{ key: 'food', displayNameSv: 'Mat' }]),
  ];

  it('parses month/year dashboard query params', () => {
    const monthly = parseDashboardRequestQuery({
      interval: 'monthly',
      mode: 'amount',
      view: 'category',
      year: '2026',
      month: '1',
    });
    expect(monthly.year).toBe(2026);
    expect(monthly.month).toBe(1);

    const yearly = parseDashboardRequestQuery({
      interval: 'yearly',
      mode: 'amount',
      view: 'trend',
      year: '2026',
    });
    expect(yearly.interval).toBe('yearly');
    expect(yearly.month).toBeUndefined();
  });

  it('returns per-receipt data in amount mode', () => {
    const query = parseDashboardRequestQuery({
      interval: 'monthly',
      mode: 'amount',
      view: 'receipt',
      year: '2026',
      month: '1',
    });
    const janRows = rows.filter(
      (r) => r.receipt.purchasedAt?.getUTCMonth() === 0,
    );
    const payload = buildDashboardResponse(janRows, query);
    expect(payload.view).toBe('receipt');
    expect(payload.mode).toBe('amount');
    expect(payload.data).toHaveLength(2);
    expect(payload.currency).toBe('SEK');
    const receiptData = payload.data as Array<{
      receiptId: string;
      purchasedAt: string;
    }>;
    expect(receiptData[0].receiptId).toBe('r2');
    expect(receiptData[1].receiptId).toBe('r1');
  });

  it('sorts receipt view by purchase date descending regardless of row order', () => {
    const query = parseDashboardRequestQuery({
      interval: 'monthly',
      mode: 'amount',
      view: 'receipt',
      year: '2026',
      month: '1',
    });
    const janRows = [
      row('1', 10, 'early', '2026-01-02', [
        { key: 'food', displayNameSv: 'Mat' },
      ]),
      row('2', 20, 'late', '2026-01-28', [
        { key: 'food', displayNameSv: 'Mat' },
      ]),
    ];
    const payload = buildDashboardResponse([janRows[1], janRows[0]], query);
    const receiptData = payload.data as Array<{ receiptId: string }>;
    expect(receiptData.map((r) => r.receiptId)).toEqual(['late', 'early']);
  });

  it('sorts receipts without purchase date after dated receipts', () => {
    const query = parseDashboardRequestQuery({
      interval: 'monthly',
      mode: 'amount',
      view: 'receipt',
      year: '2026',
      month: '1',
    });
    const dated = row('1', 10, 'has-date', '2026-01-15', [
      { key: 'food', displayNameSv: 'Mat' },
    ]);
    const noPurchase: FakeRow = {
      id: '2',
      totalPrice: { toNumber: () => 5 },
      receipt: {
        id: 'no-date',
        merchantName: 'X',
        purchasedAt: null,
      },
      categories: [],
    };
    const payload = buildDashboardResponse([noPurchase, dated], query);
    const receiptData = payload.data as Array<{ receiptId: string }>;
    expect(receiptData.map((r) => r.receiptId)).toEqual([
      'has-date',
      'no-date',
    ]);
  });

  it('returns stacked category chart and slice percentages sum to ~100', () => {
    const query = parseDashboardRequestQuery({
      interval: 'yearly',
      mode: 'percentage',
      view: 'category',
      year: '2026',
    });
    const payload = buildDashboardResponse(rows, query);
    expect(payload.data).toHaveLength(1);
    const stacked = payload.data[0] as DashboardCategoryStackedDto;
    expect(stacked.shape).toBe('stacked');
    const total = stacked.series
      .flatMap((s) => s.data)
      .reduce((sum, v) => sum + v, 0);
    expect(total).toBeGreaterThan(99.9);
    expect(total).toBeLessThan(100.1);
  });

  it('groups subcategories under taxonomy parent bars', () => {
    const mixed: FakeRow[] = [
      row('a', 200, 'rx', '2026-04-01', [
        {
          key: 'beer',
          displayNameSv: 'Öl',
          parent: { key: 'alcohol', displayNameSv: 'Alkohol' },
        },
        { key: 'alcohol', displayNameSv: 'Alkohol', parent: null },
      ]),
    ];
    const query = parseDashboardRequestQuery({
      interval: 'yearly',
      mode: 'amount',
      view: 'category',
      year: '2026',
    });
    const stacked = buildDashboardResponse(mixed, query)
      .data[0] as DashboardCategoryStackedDto;
    expect(stacked.parents).toHaveLength(1);
    expect(stacked.parents[0].displayNameSv).toBe('Alkohol');
    const beerSeries = stacked.series.find((s) => s.key === 'beer');
    const alcoholSeries = stacked.series.find((s) => s.key === 'alcohol');
    expect(beerSeries?.data[0]).toBe(100);
    expect(alcoholSeries?.data[0]).toBe(100);
  });

  it('returns trend buckets for monthly/yearly intervals', () => {
    const monthly = parseDashboardRequestQuery({
      interval: 'monthly',
      mode: 'amount',
      view: 'trend',
      year: '2026',
    });
    const yearly = parseDashboardRequestQuery({
      interval: 'yearly',
      mode: 'amount',
      view: 'trend',
      year: '2026',
    });

    const monthlyPayload = buildDashboardResponse(rows, monthly);
    const yearlyPayload = buildDashboardResponse(rows, yearly);

    expect(monthlyPayload.data).toHaveLength(2); // 2026-01 and 2026-02
    expect(yearlyPayload.data).toHaveLength(1); // 2026
  });
});
