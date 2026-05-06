import { ExpenseItemDto, ExpenseItemSchema } from 'shared-types';

export interface ExpenseItem extends ExpenseItemDto {
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export type CreateExpenseItemInput = Omit<ExpenseItemDto, 'id'>;

export function createExpenseItem(input: CreateExpenseItemInput): ExpenseItem {
  const parsed = ExpenseItemSchema.omit({ id: true }).parse(input);
  const now = new Date();

  return {
    ...parsed,
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
  };
}
