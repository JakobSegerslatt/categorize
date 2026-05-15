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
 * Categories to show on a line item: drops a category when the same key appears on a
 * strict majority of the other lines on the receipt (so a broad tag repeated everywhere
 * does not drown out more specific labels).
 */
export function visibleReceiptLineItemCategories(
  item: DashboardReceiptExpenseItem,
  allItems: DashboardReceiptExpenseItem[],
): DashboardReceiptExpenseCategorization[] {
  const others = allItems.filter((i) => i.id !== item.id);
  const n = others.length;
  if (n === 0) {
    return item.categories;
  }
  return item.categories.filter((c) => {
    const countOnOthers = others.filter((o) =>
      o.categories.some((oc) => oc.key === c.key),
    ).length;
    return countOnOthers * 2 <= n;
  });
}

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
  /** True while DELETE /receipts/:id is in flight. */
  isDeleting: boolean;
  /** Error from last delete attempt. */
  deleteError: string | null;
};
