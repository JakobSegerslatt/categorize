import {
  CategoryDto,
  CategorySchema,
  CategorizationDto,
  CategorizationSchema,
} from 'shared-types';

export interface Category extends CategoryDto {
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export type ExpenseCategorization = CategorizationDto;

export function createCategory(input: CategoryDto): Category {
  const parsed = CategorySchema.parse(input);
  const now = new Date();

  return {
    ...parsed,
    id: parsed.id ?? crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
  };
}

export function createExpenseCategorization(
  input: CategorizationDto,
): ExpenseCategorization {
  return CategorizationSchema.parse(input);
}
