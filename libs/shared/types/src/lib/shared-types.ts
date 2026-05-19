import { z } from 'zod';

export const SupportedCurrencySchema = z.enum(['SEK']);
export type SupportedCurrency = z.infer<typeof SupportedCurrencySchema>;

export const ReceiptLifecycleStatusSchema = z.enum([
  'uploaded',
  'ocr_processing_client',
  'ocr_done',
  'ocr_failed',
  'categorization_processing',
  'categorized',
  'categorization_failed',
]);
export type ReceiptLifecycleStatus = z.infer<
  typeof ReceiptLifecycleStatusSchema
>;

export const CategorySchema = z.object({
  id: z.string().min(1).optional(),
  key: z.string().min(1),
  displayNameSv: z.string().min(1),
  parentCategoryId: z.string().min(1).nullable().optional(),
});
export type CategoryDto = z.infer<typeof CategorySchema>;

export const CategorizationSchema = z.object({
  key: z.string().min(1),
  confidence: z.number().min(0).max(1),
});
export type CategorizationDto = z.infer<typeof CategorizationSchema>;

/** Category assignment shape returned by the LLM (includes Swedish label). */
export const LlmCategoryAssignmentSchema = z.object({
  key: z.string().min(1),
  svTranslation: z.string().min(1),
  confidence: z.number().min(0).max(1),
});
export type LlmCategoryAssignmentDto = z.infer<
  typeof LlmCategoryAssignmentSchema
>;

export const ExpenseItemSchema = z.object({
  id: z.string().min(1).optional(),
  receiptId: z.string().min(1).optional(),
  userId: z.string().min(1).optional(),
  name: z.string().min(1),
  quantity: z.number().positive(),
  unitPrice: z.number().nonnegative(),
  totalPrice: z.number().nonnegative(),
  categories: z.array(CategorizationSchema).min(1),
});
export type ExpenseItemDto = z.infer<typeof ExpenseItemSchema>;

export const ReceiptSchema = z.object({
  id: z.string().min(1).optional(),
  userId: z.string().min(1),
  merchantName: z.string().min(1),
  purchaseDate: z.string().date(),
  currency: SupportedCurrencySchema,
  totalAmount: z.number().nonnegative(),
  location: z.string().min(1).optional(),
  rawOcrText: z.string().min(1).optional(),
  status: ReceiptLifecycleStatusSchema.default('uploaded'),
  items: z.array(ExpenseItemSchema).default([]),
});
export type ReceiptDto = z.infer<typeof ReceiptSchema>;

export const DashboardIntervalSchema = z.enum(['monthly', 'yearly']);
export type DashboardInterval = z.infer<typeof DashboardIntervalSchema>;

export const DashboardModeSchema = z.enum(['amount', 'percentage']);
export type DashboardMode = z.infer<typeof DashboardModeSchema>;

export const DashboardViewSchema = z.enum(['receipt', 'category', 'trend']);
export type DashboardView = z.infer<typeof DashboardViewSchema>;

export const DashboardQuerySchema = z.object({
  interval: DashboardIntervalSchema.default('monthly'),
  mode: DashboardModeSchema.default('amount'),
  view: DashboardViewSchema.default('category'),
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12).optional(),
});
export type DashboardQueryDto = z.infer<typeof DashboardQuerySchema>;

export const AuthContextSchema = z.object({
  userId: z.string().min(1),
  email: z.string().email(),
  roles: z.array(z.string().min(1)).default([]),
});
export type AuthContextDto = z.infer<typeof AuthContextSchema>;

export const ReceiptIngestionPayloadSchema = z.object({
  receipt: ReceiptSchema.omit({ items: true }),
  items: z.array(ExpenseItemSchema),
});
export type ReceiptIngestionPayloadDto = z.infer<
  typeof ReceiptIngestionPayloadSchema
>;

export const LlmReceiptSummarySchema = z.object({
  merchant_name: z.string().min(1),
  purchase_date: z.string().date(),
  currency: SupportedCurrencySchema,
  total_amount: z.number().nonnegative(),
  location: z.string().min(1).optional(),
});
export type LlmReceiptSummaryDto = z.infer<typeof LlmReceiptSummarySchema>;

export const LlmItemSchema = z.object({
  name: z.string().min(1),
  quantity: z.number().positive(),
  unit_price: z.number().nonnegative(),
  total_price: z.number().nonnegative(),
  categories: z.array(LlmCategoryAssignmentSchema).min(2),
});
export type LlmItemDto = z.infer<typeof LlmItemSchema>;

export const LlmCategorizationResponseSchema = z.object({
  receipt: LlmReceiptSummarySchema,
  items: z.array(LlmItemSchema),
});
export type LlmCategorizationResponseDto = z.infer<
  typeof LlmCategorizationResponseSchema
>;

export function parseReceipt(input: unknown): ReceiptDto {
  return ReceiptSchema.parse(input);
}

export function parseExpenseItem(input: unknown): ExpenseItemDto {
  return ExpenseItemSchema.parse(input);
}

export function parseDashboardQuery(input: unknown): DashboardQueryDto {
  return DashboardQuerySchema.parse(input);
}

export function parseReceiptIngestionPayload(
  input: unknown,
): ReceiptIngestionPayloadDto {
  return ReceiptIngestionPayloadSchema.parse(input);
}

export function parseLlmCategorizationResponse(
  input: unknown,
): LlmCategorizationResponseDto {
  return LlmCategorizationResponseSchema.parse(input);
}
