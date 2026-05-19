import { z } from 'zod';
import type {
  DashboardMode,
  DashboardQueryDto,
  DashboardView,
} from 'shared-types';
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
      parent: { key: string; displayNameSv: string } | null;
    };
  }>;
};

/** Payload for category view: one bar per top-level taxonomy parent, stacked by assigned subcategory. */
export type DashboardCategoryStackedDto = {
  shape: 'stacked';
  parents: Array<{ key: string; displayNameSv: string; value: number }>;
  series: Array<{ key: string; displayNameSv: string; data: number[] }>;
};

const TOP_TAXONOMY_PARENT_BARS = 10;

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

function asModeValue(
  value: number,
  total: number,
  mode: DashboardMode,
): number {
  if (mode === 'amount') {
    return round2(value);
  }
  if (total <= 0) {
    return 0;
  }
  return round2((value / total) * 100);
}

/** Sort key for purchase date (latest first). Missing purchase date sorts last. */
const NO_PURCHASE_SORT_MS = Number.NEGATIVE_INFINITY;

function receiptSortKeyMs(
  receipt: ExpenseItemWithRelations['receipt'],
): number {
  return receipt.purchasedAt?.getTime() ?? NO_PURCHASE_SORT_MS;
}

function formatTrendLabel(
  date: Date,
  interval: DashboardQueryDto['interval'],
): string {
  if (interval === 'yearly') {
    return `${date.getUTCFullYear()}`;
  }
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function buildDashboardData(
  rows: ExpenseItemWithRelations[],
  query: DashboardQueryDto,
): unknown[] {
  const totalAmount = rows.reduce(
    (sum, row) => sum + row.totalPrice.toNumber(),
    0,
  );

  if (query.view === 'receipt') {
    type ReceiptAgg = {
      receiptId: string;
      merchantName: string;
      purchasedAt: string;
      amount: number;
      sortKeyMs: number;
    };
    const byReceipt = new Map<string, ReceiptAgg>();
    for (const row of rows) {
      const existing = byReceipt.get(row.receipt.id);
      const nextAmount = (existing?.amount ?? 0) + row.totalPrice.toNumber();
      byReceipt.set(row.receipt.id, {
        receiptId: row.receipt.id,
        merchantName: row.receipt.merchantName ?? 'Unknown',
        purchasedAt: row.receipt.purchasedAt?.toISOString() ?? '',
        amount: nextAmount,
        sortKeyMs: receiptSortKeyMs(row.receipt),
      });
    }
    return [...byReceipt.values()]
      .sort((a, b) => b.sortKeyMs - a.sortKeyMs)
      .map(({ sortKeyMs: _sortKeyMs, ...entry }) => ({
        ...entry,
        value: asModeValue(entry.amount, totalAmount, query.mode),
      }));
  }

  if (query.view === 'category') {
    type SubBucket = {
      subKey: string;
      subDisplayNameSv: string;
      amount: number;
    };
    type ParentBucket = {
      parentKey: string;
      parentDisplayNameSv: string;
      subs: Map<string, SubBucket>;
    };

    const byParent = new Map<string, ParentBucket>();
    for (const row of rows) {
      if (row.categories.length === 0) {
        continue;
      }
      const splitAmount = row.totalPrice.toNumber() / row.categories.length;
      for (const link of row.categories) {
        const cat = link.category;
        const parentKey = cat.parent?.key ?? cat.key;
        const parentDisplayNameSv =
          cat.parent?.displayNameSv ?? cat.displayNameSv;
        const subKey = cat.key;
        const subDisplayNameSv = cat.displayNameSv;

        let parentBucket = byParent.get(parentKey);
        if (!parentBucket) {
          parentBucket = {
            parentKey,
            parentDisplayNameSv,
            subs: new Map(),
          };
          byParent.set(parentKey, parentBucket);
        }
        const existingSub = parentBucket.subs.get(subKey);
        const nextSubAmount = (existingSub?.amount ?? 0) + splitAmount;
        parentBucket.subs.set(subKey, {
          subKey,
          subDisplayNameSv,
          amount: nextSubAmount,
        });
      }
    }

    if (byParent.size === 0) {
      return [];
    }

    const rankedAll = [...byParent.values()]
      .map((p) => ({
        bucket: p,
        parentTotalAmount: [...p.subs.values()].reduce(
          (s, sub) => s + sub.amount,
          0,
        ),
      }))
      .sort((a, b) => b.parentTotalAmount - a.parentTotalAmount);

    let rankedParents: typeof rankedAll;
    if (rankedAll.length <= TOP_TAXONOMY_PARENT_BARS) {
      rankedParents = rankedAll;
    } else {
      const head = rankedAll.slice(0, TOP_TAXONOMY_PARENT_BARS - 1);
      const tail = rankedAll.slice(TOP_TAXONOMY_PARENT_BARS - 1);
      const mergedSubs = new Map<string, SubBucket>();
      let mergedParentTotal = 0;
      for (const { bucket } of tail) {
        mergedParentTotal += [...bucket.subs.values()].reduce(
          (s, sub) => s + sub.amount,
          0,
        );
        for (const sub of bucket.subs.values()) {
          const prev = mergedSubs.get(sub.subKey);
          if (prev) {
            prev.amount += sub.amount;
            prev.subDisplayNameSv = sub.subDisplayNameSv;
          } else {
            mergedSubs.set(sub.subKey, { ...sub });
          }
        }
      }
      rankedParents = [
        ...head,
        {
          bucket: {
            parentKey: '__other_parents__',
            parentDisplayNameSv: 'Övrigt',
            subs: mergedSubs,
          },
          parentTotalAmount: mergedParentTotal,
        },
      ];
    }

    const subTotals = new Map<
      string,
      { key: string; displayNameSv: string; amount: number }
    >();
    for (const { bucket } of rankedParents) {
      for (const sub of bucket.subs.values()) {
        const prev = subTotals.get(sub.subKey);
        if (prev) {
          prev.amount += sub.amount;
          prev.displayNameSv = sub.subDisplayNameSv;
        } else {
          subTotals.set(sub.subKey, {
            key: sub.subKey,
            displayNameSv: sub.subDisplayNameSv,
            amount: sub.amount,
          });
        }
      }
    }

    const seriesMeta = [...subTotals.values()].sort(
      (a, b) => b.amount - a.amount,
    );

    const parents = rankedParents.map(({ bucket, parentTotalAmount }) => ({
      key: bucket.parentKey,
      displayNameSv: bucket.parentDisplayNameSv,
      value: asModeValue(parentTotalAmount, totalAmount, query.mode),
    }));

    const series: DashboardCategoryStackedDto['series'] = seriesMeta.map(
      (meta) => ({
        key: meta.key,
        displayNameSv: meta.displayNameSv,
        data: rankedParents.map(({ bucket }) => {
          const sub = bucket.subs.get(meta.key);
          const sliceAmount = sub?.amount ?? 0;
          return asModeValue(sliceAmount, totalAmount, query.mode);
        }),
      }),
    );

    const stacked: DashboardCategoryStackedDto = {
      shape: 'stacked',
      parents,
      series,
    };
    return [stacked];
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
  query: DashboardQueryDto,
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
