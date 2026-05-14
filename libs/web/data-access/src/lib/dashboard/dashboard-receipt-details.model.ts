/**
 * Categorization row for a line item (includes display name from category master).
 */
export type DashboardReceiptExpenseCategorization = {
  key: string;
  displayNameSv: string;
  confidence: number;
};

/**
 * Extracted expense line persisted for a receipt.
 */
export type DashboardReceiptExpenseItem = {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  categories: DashboardReceiptExpenseCategorization[];
};

/**
 * Receipt details panel state: identity, loaded fields, and request status.
 */
export type DashboardReceiptDetails = {
  id: string;
  /** True after the first details request for this receipt finished (success or error). */
  detailsFetchCompleted: boolean;
  merchantName: string | null;
  purchasedAt: string | null;
  rawOcrText: string | null;
  currency: string | null;
  items: DashboardReceiptExpenseItem[];
  isLoading: boolean;
  errorMessage: string | null;
  /** True while POST /categorize or POST /ocr (re-OCR) runs and receipt is being refetched. */
  isExtractingLineItems: boolean;
  /** Error from last categorize or re-OCR attempt. */
  extractLineItemsError: string | null;
};
