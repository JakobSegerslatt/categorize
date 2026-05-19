import { Prisma, type PrismaClient } from '@prisma/client';

import type { LlmCategorizationResponseDto } from 'shared-types';

import { logger } from './logger';

function roundMoney(value: number): string {
  return value.toFixed(2);
}

/**
 * Applies validated LLM output: updates receipt summary fields, replaces expense rows and category joins.
 */
export async function persistCategorizedReceipt(
  prisma: PrismaClient,
  params: {
    receiptId: string;
    userId: string;
    categorization: LlmCategorizationResponseDto;
  },
): Promise<void> {
  const { receiptId, userId, categorization } = params;
  const { receipt: header, items } = categorization;

  if (items.length === 0) {
    throw new Error(
      'Cannot persist categorization without at least one line item',
    );
  }

  const categoryKeys = new Set<string>();
  const svTranslationByKey = new Map<string, string>();
  for (const row of items) {
    for (const cat of row.categories) {
      categoryKeys.add(cat.key);
      const trimmed = cat.svTranslation.trim();
      const existing = svTranslationByKey.get(cat.key);
      if (existing === undefined) {
        svTranslationByKey.set(cat.key, trimmed);
      } else if (existing !== trimmed) {
        logger.warn(
          'Conflicting svTranslation for category key; keeping first',
          {
            key: cat.key,
            first: existing,
            second: trimmed,
          },
        );
      }
    }
  }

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

    const foundRows = await tx.category.findMany({
      where: { key: { in: [...categoryKeys] } },
      select: { id: true, key: true },
    });
    const idByKey = new Map(foundRows.map((row) => [row.key, row.id]));

    for (const key of categoryKeys) {
      if (idByKey.has(key)) {
        continue;
      }
      const displayNameSv = svTranslationByKey.get(key);
      if (!displayNameSv) {
        throw new Error(`Missing svTranslation for new category key: ${key}`);
      }
      try {
        const created = await tx.category.create({
          data: { key, displayNameSv },
          select: { id: true },
        });
        idByKey.set(key, created.id);
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          const row = await tx.category.findUniqueOrThrow({
            where: { key },
            select: { id: true },
          });
          idByKey.set(key, row.id);
        } else {
          throw error;
        }
      }
    }

    for (const row of items) {
      const dedupConfidenceByCategoryId = new Map<string, number>();
      for (const cat of row.categories) {
        const categoryId = idByKey.get(cat.key);
        if (!categoryId) {
          throw new Error(`Category id not resolved for key: ${cat.key}`);
        }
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
            create: [...dedupConfidenceByCategoryId.entries()].map(
              ([categoryId, confidence]) => ({
                categoryId,
                confidence: new Prisma.Decimal(confidence.toFixed(4)),
              }),
            ),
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
