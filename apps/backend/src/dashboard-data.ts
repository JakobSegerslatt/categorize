import { z } from 'zod';
import type { DashboardMode, DashboardQueryDto, DashboardView } from 'shared-types';
import { parseDashboardQuery } from 'shared-types';

export type ExpenseItemWithRelations = {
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
    };
  }>;
};

const DashboardRequestQuerySchema = z.object({
  interval: z.enum(['monthly', 'yearly']).optional(),
  mode: z.enum(['amount', 'percentage']).optional(),
  view: z.enum(['receipt', 'category', 'trend']).optional(),
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12).optional(),
});

export function parseDashboardRequestQuery(input: unknown): DashboardQueryDto {
  const parsed = DashboardRequestQuerySchema.parse(input);
  return parseDashboardQuery(parsed);
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function asModeValue(value: number, total: number, mode: DashboardMode): number {
  if (mode === 'amount') {
    return round2(value);
  }
  if (total <= 0) {
    return 0;
  }
  return round2((value / total) * 100);
}

function formatTrendLabel(date: Date, interval: DashboardQueryDto['interval']): string {
  if (interval === 'yearly') {
    return `${date.getUTCFullYear()}`;
  }
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function buildDashboardData(rows: ExpenseItemWithRelations[], query: DashboardQueryDto): unknown[] {
  const totalAmount = rows.reduce((sum, row) => sum + row.totalPrice.toNumber(), 0);

  if (query.view === 'receipt') {
    const byReceipt = new Map<string, { receiptId: string; merchantName: string; purchasedAt: string; amount: number }>();
    for (const row of rows) {
      const existing = byReceipt.get(row.receipt.id);
      const nextAmount = (existing?.amount ?? 0) + row.totalPrice.toNumber();
      byReceipt.set(row.receipt.id, {
        receiptId: row.receipt.id,
        merchantName: row.receipt.merchantName ?? 'Unknown',
        purchasedAt: row.receipt.purchasedAt?.toISOString() ?? '',
        amount: nextAmount,
      });
    }
    return [...byReceipt.values()].map((entry) => ({
      ...entry,
      value: asModeValue(entry.amount, totalAmount, query.mode),
    }));
  }

  if (query.view === 'category') {
    const byCategory = new Map<string, { key: string; displayNameSv: string; amount: number }>();
    for (const row of rows) {
      if (row.categories.length === 0) {
        continue;
      }
      const splitAmount = row.totalPrice.toNumber() / row.categories.length;
      for (const link of row.categories) {
        const existing = byCategory.get(link.category.key);
        byCategory.set(link.category.key, {
          key: link.category.key,
          displayNameSv: link.category.displayNameSv,
          amount: (existing?.amount ?? 0) + splitAmount,
        });
      }
    }
    return [...byCategory.values()].map((entry) => ({
      ...entry,
      value: asModeValue(entry.amount, totalAmount, query.mode),
    }));
  }

  const byBucket = new Map<string, number>();
  for (const row of rows) {
    const purchasedAt = row.receipt.purchasedAt;
    if (!purchasedAt) {
      continue;
    }
    const label = formatTrendLabel(purchasedAt, query.interval);
    byBucket.set(label, (byBucket.get(label) ?? 0) + row.totalPrice.toNumber());
  }
  return [...byBucket.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, amount]) => ({
      label,
      amount: round2(amount),
      value: asModeValue(amount, totalAmount, query.mode),
    }));
}

export function buildDashboardResponse(
  rows: ExpenseItemWithRelations[],
  query: DashboardQueryDto
): {
  interval: DashboardQueryDto['interval'];
  mode: DashboardMode;
  view: DashboardView;
  year: number;
  month?: number;
  currency: 'SEK';
  data: unknown[];
} {
  return {
    interval: query.interval,
    mode: query.mode,
    view: query.view,
    year: query.year,
    month: query.month,
    currency: 'SEK',
    data: buildDashboardData(rows, query),
  };
}
