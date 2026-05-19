import {
  ReceiptDto,
  ReceiptSchema,
  type ReceiptLifecycleStatus,
} from 'shared-types';

export interface Receipt extends ReceiptDto {
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateReceiptInput {
  userId: string;
  merchantName: string;
  purchaseDate: string;
  totalAmount: number;
  currency?: ReceiptDto['currency'];
  location?: string;
  rawOcrText?: string;
  status?: ReceiptLifecycleStatus;
}

export function createReceipt(input: CreateReceiptInput): Receipt {
  const parsed = ReceiptSchema.omit({ id: true, items: true }).parse({
    ...input,
    currency: input.currency ?? 'SEK',
    status: input.status ?? 'uploaded',
  });

  const now = new Date();
  return {
    ...parsed,
    id: crypto.randomUUID(),
    items: [],
    createdAt: now,
    updatedAt: now,
  };
}
