import { Prisma, type PrismaClient } from '@prisma/client';

import type { LlmCategorizationResponseDto } from 'shared-types';

import { logger } from './logger';

/** Absolute tolerance in SEK. */
export const RECEIPT_TOTAL_TOLERANCE_ABS_SEK = 5;

/** Relative tolerance versus receipt header total (e.g. 0.05 = 5%). */
export const RECEIPT_TOTAL_TOLERANCE_REL = 0.05;

export class TotalMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TotalMismatchError';
  }
}

export function allowedReceiptTotalDifference(receiptTotal: number): number {
  return Math.max(RECEIPT_TOTAL_TOLERANCE_ABS_SEK, RECEIPT_TOTAL_TOLERANCE_REL * Math.max(receiptTotal, 0));
}

export function totalsWithinTolerance(itemsSum: number, receiptTotal: number): boolean {
  const diff = Math.abs(itemsSum - receiptTotal);
  return diff <= allowedReceiptTotalDifference(receiptTotal);
}

function roundMoney(value: number): string {
  return value.toFixed(2);
}

/**
 * Applies validated LLM output: updates receipt summary fields, replaces expense rows and category joins.
 */
export async function persistCategorizedReceipt(
  prisma: PrismaClient,
  params: { receiptId: string; userId: string; categorization: LlmCategorizationResponseDto }
): Promise<void> {
  const { receiptId, userId, categorization } = params;
  const { receipt: header, items } = categorization;

  if (items.length === 0) {
    throw new Error('Cannot persist categorization without at least one line item');
  }

  const sumItems = items.reduce((accumulator, row) => accumulator + row.total_price, 0);
  if (!totalsWithinTolerance(sumItems, header.total_amount)) {
    const allowance = allowedReceiptTotalDifference(header.total_amount);
    throw new TotalMismatchError(
      `Line totals (${roundMoney(sumItems)} SEK) differ from receipt total (${roundMoney(
        header.total_amount
      )} SEK) by more than tolerance (${roundMoney(allowance)} SEK)`
    );
  }

  const categoryKeys = new Set<string>();
  for (const row of items) {
    for (const cat of row.categories) {
      categoryKeys.add(cat.key);
    }
  }

  const found = await prisma.category.findMany({
    where: { key: { in: [...categoryKeys] } },
    select: { id: true, key: true },
  });
  const idByKey = new Map(found.map((row) => [row.key, row.id]));

  const unresolvedKeys = [...categoryKeys].filter((key) => !idByKey.has(key));

  let fallbackId: string | undefined;
  if (unresolvedKeys.length > 0) {
    for (const key of unresolvedKeys) {
      logger.warn('Unknown category key in LLM output; mapping to other', { key });
    }

    const fallbackRow = await prisma.category.findUnique({
      where: { key: 'other' },
      select: { id: true },
    });
    if (!fallbackRow) {
      throw new Error(
        `Unknown categorization keys [${unresolvedKeys.join(
          ', '
        )}] and fallback category "other" was not found — run prisma seed.`
      );
    }
    fallbackId = fallbackRow.id;
  }

  const resolveCategoryId = (key: string): string => {
    const resolved = idByKey.get(key);
    if (resolved) {
      return resolved;
    }
    if (!fallbackId) {
      throw new Error(
        `Unknown category key "${key}" with no seeded "other" row to fall back — run prisma seed.`
      );
    }
    return fallbackId;
  };

  const purchasedAt = new Date(`${header.purchase_date}T12:00:00.000Z`);
  logger.info('Persisting categorized receipt payload', {
    receiptId,
    userId,
    items: items.length,
    merchantName: header.merchant_name,
  });

  await prisma.$transaction(async (tx) => {
    await tx.expenseItem.deleteMany({ where: { receiptId } });

    await tx.receipt.update({
      where: { id: receiptId },
      data: {
        merchantName: header.merchant_name,
        purchasedAt,
        totalAmount: new Prisma.Decimal(roundMoney(header.total_amount)),
        currency: header.currency,
        status: 'categorized',
      },
    });

    for (const row of items) {
      const dedupConfidenceByCategoryId = new Map<string, number>();
      for (const cat of row.categories) {
        const categoryId = resolveCategoryId(cat.key);
        const next = dedupConfidenceByCategoryId.get(categoryId);
        if (next === undefined || cat.confidence > next) {
          dedupConfidenceByCategoryId.set(categoryId, cat.confidence);
        }
      }

      await tx.expenseItem.create({
        data: {
          receiptId,
          userId,
          description: row.name,
          quantity: new Prisma.Decimal(String(row.quantity)),
          unitPrice: new Prisma.Decimal(roundMoney(row.unit_price)),
          totalPrice: new Prisma.Decimal(roundMoney(row.total_price)),
          categories: {
            create: [...dedupConfidenceByCategoryId.entries()].map(([categoryId, confidence]) => ({
              categoryId,
              confidence: new Prisma.Decimal(confidence.toFixed(4)),
            })),
          },
        },
      });
    }
  });
  logger.info('Persisted categorized receipt payload', {
    receiptId,
    userId,
    items: items.length,
  });
}
