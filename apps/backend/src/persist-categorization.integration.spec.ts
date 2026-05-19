/**
 * Requires DATABASE_URL pointing at Postgres with migrations applied.
 */
import 'dotenv/config';

import type { LlmCategorizationResponseDto } from 'shared-types';

import { persistCategorizedReceipt } from './persist-categorization';
import { prisma } from './prisma';

const SHOULD_RUN_INTEGRATION = Boolean(process.env.DATABASE_URL);

/** Keys used only by this suite (avoid coupling to prisma seed ordering). */
const K_FOOD = '__it_persist_food';
const K_DAIRY = '__it_persist_dairy';
const K_OTHER = '__it_persist_other';
const INT_EMAIL = 'persist-integration@categorize.local';

(SHOULD_RUN_INTEGRATION ? describe : describe.skip)(
  'persistCategorizedReceipt integration',
  () => {
    let userId!: string;
    let receiptId: string | null = null;

    beforeAll(async () => {
      const user = await prisma.user.upsert({
        where: { email: INT_EMAIL },
        update: {},
        create: { email: INT_EMAIL },
        select: { id: true },
      });
      userId = user.id;

      const food = await prisma.category.upsert({
        where: { key: K_FOOD },
        update: { displayNameSv: 'IT Mat' },
        create: { key: K_FOOD, displayNameSv: 'IT Mat' },
      });

      await prisma.category.upsert({
        where: { key: K_DAIRY },
        update: { displayNameSv: 'IT Mejeri' },
        create: {
          key: K_DAIRY,
          displayNameSv: 'IT Mejeri',
          parentCategoryId: food.id,
        },
      });

      await prisma.category.upsert({
        where: { key: K_OTHER },
        update: { displayNameSv: 'IT Övrigt' },
        create: { key: K_OTHER, displayNameSv: 'IT Övrigt' },
      });
    });

    afterEach(async () => {
      if (receiptId) {
        await prisma.receipt
          .deleteMany({ where: { id: receiptId } })
          .catch(() => undefined);
        receiptId = null;
      }
    });

    it('persists expense items with multi-category joins', async () => {
      const receipt = await prisma.receipt.create({
        data: {
          userId,
          imageUrl: 'integration-test.png',
          status: 'ocr_done',
          rawOcrText: 'Stub OCR',
        },
        select: { id: true },
      });
      receiptId = receipt.id;

      const categorization: LlmCategorizationResponseDto = {
        receipt: {
          merchant_name: 'ICA Integration',
          purchase_date: '2026-05-01',
          currency: 'SEK',
          total_amount: 45,
        },
        items: [
          {
            name: 'Ost',
            quantity: 1,
            unit_price: 45,
            total_price: 45,
            categories: [
              { key: K_DAIRY, svTranslation: 'IT Mejeri', confidence: 0.9 },
              { key: K_FOOD, svTranslation: 'IT Mat', confidence: 0.42 },
            ],
          },
        ],
      };

      await persistCategorizedReceipt(prisma, {
        receiptId,
        userId,
        categorization,
      });

      const persisted = await prisma.receipt.findUnique({
        where: { id: receiptId },
        include: {
          expenseItems: {
            include: { categories: true },
          },
        },
      });

      expect(persisted?.status).toBe('categorized');
      expect(persisted?.merchantName).toBe('ICA Integration');
      expect(persisted?.expenseItems).toHaveLength(1);

      const line = persisted?.expenseItems[0];
      expect(line?.description).toBe('Ost');
      const categoryJoins = line?.categories ?? [];
      expect(categoryJoins).toHaveLength(2);

      const meta = await prisma.category.findMany({
        where: { key: { in: [K_DAIRY, K_FOOD] } },
        select: { id: true, key: true },
      });
      expect(meta.length).toBe(2);

      const joinCategoryIds = new Set(
        categoryJoins.map((joined) => joined.categoryId),
      );
      for (const row of meta) {
        expect(joinCategoryIds.has(row.id)).toBe(true);
      }
    });

    it('persists when line sum and header total disagree', async () => {
      const receipt = await prisma.receipt.create({
        data: {
          userId,
          imageUrl: 'integration-test-2.png',
          status: 'ocr_done',
          rawOcrText: 'Stub',
        },
        select: { id: true },
      });
      receiptId = receipt.id;

      const categorization: LlmCategorizationResponseDto = {
        receipt: {
          merchant_name: 'Mismatched totals',
          purchase_date: '2026-05-02',
          currency: 'SEK',
          total_amount: 999,
        },
        items: [
          {
            name: 'X',
            quantity: 1,
            unit_price: 1,
            total_price: 1,
            categories: [
              { key: K_OTHER, svTranslation: 'IT Övrigt', confidence: 1 },
              { key: K_FOOD, svTranslation: 'IT Mat', confidence: 0.4 },
            ],
          },
        ],
      };

      await persistCategorizedReceipt(prisma, {
        receiptId: receipt.id,
        userId,
        categorization,
      });

      const persisted = await prisma.receipt.findUnique({
        where: { id: receipt.id },
        include: { expenseItems: true },
      });
      expect(persisted?.status).toBe('categorized');
      expect(Number(persisted?.totalAmount)).toBe(999);
      expect(persisted?.merchantName).toBe('Mismatched totals');
      expect(persisted?.expenseItems ?? []).toHaveLength(1);
      expect(Number(persisted?.expenseItems[0]?.totalPrice)).toBe(1);
    });
  },
);
