import {
  HttpClient,
  HttpErrorResponse,
  HttpParams,
} from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { formatSek } from '../format-sek';
import type { DashboardQuery } from './dashboard-query.model';
import type { DashboardReceiptDetails } from './dashboard-receipt-details.model';

type ReceiptRow = {
  receiptId: string;
  merchantName: string;
  purchasedAt: string;
  value: number;
};

/** Category tab: stacked bars (taxonomy parent) with series = subcategory slices. */
export type DashboardCategoryStackedChart = {
  shape: 'stacked';
  parents: Array<{ key: string; displayNameSv: string; value: number }>;
  series: Array<{ key: string; displayNameSv: string; data: number[] }>;
};

type TrendBucket = {
  label: string;
  value: number;
};

type ReceiptDetailsApi = {
  id: string;
  merchantName: string | null;
  purchasedAt: string | null;
  rawOcrText: string | null;
  currency?: string | null;
  items?: Array<{
    id: string;
    name: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    categories: Array<{
      key: string;
      displayNameSv: string;
      confidence: number;
    }>;
  }>;
};

type ReceiptDetailsEntry = {
  data: ReceiptDetailsApi | null;
  isLoading: boolean;
  errorMessage: string | null;
  isExtractingLineItems: boolean;
  extractLineItemsError: string | null;
  isDeleting: boolean;
  deleteError: string | null;
};

const defaultQuery = (): DashboardQuery => ({
  interval: 'monthly',
  mode: 'amount',
  view: 'receipt',
  year: new Date().getUTCFullYear(),
  month: new Date().getUTCMonth() + 1,
});

@Injectable({ providedIn: 'root' })
export class DashboardStoreService {
  private readonly http = inject(HttpClient);

  private readonly _query = signal<DashboardQuery>(defaultQuery());
  private readonly _dashboardData = signal<unknown[]>([]);
  private readonly _isLoading = signal(false);
  private readonly _errorMessage = signal<string | null>(null);

  private readonly _receiptDetailsById = signal<
    Map<string, ReceiptDetailsEntry>
  >(new Map());

  private dashboardLoadSeq = 0;
  private dashboardLoadsInFlight = 0;

  readonly query = this._query.asReadonly();
  readonly dashboardData = this._dashboardData.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();
  readonly errorMessage = this._errorMessage.asReadonly();

  /**
   * Live receipt details for a dashboard row (multiple receipts may be loaded at once).
   */
  receiptDetailsFor(receiptId: string): DashboardReceiptDetails {
    const entry = this._receiptDetailsById().get(receiptId);
    const data = entry?.data;
    const detailsFetchCompleted = entry !== undefined && !entry.isLoading;
    return {
      id: receiptId,
      detailsFetchCompleted,
      merchantName: data?.merchantName ?? null,
      purchasedAt: data?.purchasedAt ?? null,
      rawOcrText: data?.rawOcrText ?? null,
      currency: data?.currency ?? null,
      items: data?.items ?? [],
      isLoading: entry?.isLoading ?? false,
      errorMessage: entry?.errorMessage ?? null,
      isExtractingLineItems: entry?.isExtractingLineItems ?? false,
      extractLineItemsError: entry?.extractLineItemsError ?? null,
      isDeleting: entry?.isDeleting ?? false,
      deleteError: entry?.deleteError ?? null,
    };
  }

  readonly receiptRows = computed(() => {
    if (this._query().view !== 'receipt') {
      return [] as ReceiptRow[];
    }
    return this._dashboardData() as ReceiptRow[];
  });

  readonly categoryStackChart = computed(
    (): DashboardCategoryStackedChart | null => {
      if (this._query().view !== 'category') {
        return null;
      }
      const data = this._dashboardData();
      const first = data[0];
      if (
        !first ||
        typeof first !== 'object' ||
        (first as { shape?: string }).shape !== 'stacked'
      ) {
        return null;
      }
      return first as DashboardCategoryStackedChart;
    },
  );

  readonly trendBuckets = computed(() => {
    if (this._query().view !== 'trend') {
      return [] as TrendBucket[];
    }
    return this._dashboardData() as TrendBucket[];
  });

  readonly trendMaxValue = computed(() => {
    const data = this._dashboardData();
    if (!data.length) {
      return 0;
    }
    const values = (data as Array<{ value: number }>)
      .map((x) => x.value)
      .filter((v) => Number.isFinite(v));
    if (!values.length) {
      return 0;
    }
    return Math.max(...values);
  });

  async loadDashboard(): Promise<void> {
    const seq = ++this.dashboardLoadSeq;
    this.dashboardLoadsInFlight++;
    this._isLoading.set(this.dashboardLoadsInFlight > 0);
    this._errorMessage.set(null);

    const q = this._query();

    try {
      let params = new HttpParams()
        .set('interval', q.interval)
        .set('mode', q.mode)
        .set('view', q.view)
        .set('year', String(q.year));

      if (q.interval === 'monthly' && q.month != null) {
        params = params.set('month', String(q.month));
      }

      const response = await firstValueFrom(
        this.http.get<{ data: unknown[] }>('/api/dashboard', { params }),
      );

      if (seq !== this.dashboardLoadSeq) {
        return;
      }

      this._dashboardData.set(response?.data ?? []);
      if (this._query().view !== 'receipt') {
        this.clearReceiptDetails();
      }
    } catch {
      if (seq !== this.dashboardLoadSeq) {
        return;
      }
      this._errorMessage.set('Kunde inte ladda översikten.');
    } finally {
      this.dashboardLoadsInFlight--;
      this._isLoading.set(this.dashboardLoadsInFlight > 0);
    }
  }

  onQueryChange(next: DashboardQuery): void {
    const prevView = this._query().view;
    this._query.set(next);
    if (prevView !== next.view && next.view !== 'receipt') {
      this.clearReceiptDetails();
    }
    void this.loadDashboard();
  }

  /** Amount mode: whole SEK (no öre). Percentage mode: one decimal + %. */
  formatValue(value: number): string {
    if (this._query().mode === 'percentage') {
      return `${value.toFixed(1)}%`;
    }
    return formatSek(value);
  }

  formatDateStr(iso: string): string {
    try {
      const date = iso ? new Date(iso) : null;
      if (!date) {
        return '';
      }
      return date.toLocaleDateString('sv-SE');
    } catch {
      return iso ?? '';
    }
  }

  /**
   * Fetches receipt details once per receipt until data exists without error (or in-flight).
   * Used when the user opens a line-items or OCR section on a card.
   */
  async ensureReceiptDetailsLoaded(receiptId: string): Promise<void> {
    const entry = this._receiptDetailsById().get(receiptId);
    if (entry?.isLoading) {
      return;
    }
    if (entry?.data != null && !entry.errorMessage) {
      return;
    }
    await this.loadReceiptDetails(receiptId);
  }

  async loadReceiptDetails(receiptId: string): Promise<void> {
    this._receiptDetailsById.update((map) => {
      const next = new Map(map);
      const prev = next.get(receiptId);
      next.set(receiptId, {
        data: null,
        isLoading: true,
        errorMessage: null,
        isExtractingLineItems: prev?.isExtractingLineItems ?? false,
        extractLineItemsError: null,
        isDeleting: prev?.isDeleting ?? false,
        deleteError: prev?.deleteError ?? null,
      });
      return next;
    });

    try {
      const data = await this.pullReceiptDetails(receiptId);
      this._receiptDetailsById.update((map) => {
        const next = new Map(map);
        const prev = next.get(receiptId);
        if (!prev?.isLoading) {
          return map;
        }
        next.set(receiptId, {
          data,
          isLoading: false,
          errorMessage: null,
          isExtractingLineItems: prev.isExtractingLineItems,
          extractLineItemsError: prev.extractLineItemsError,
          isDeleting: prev.isDeleting,
          deleteError: prev.deleteError,
        });
        return next;
      });
    } catch {
      this._receiptDetailsById.update((map) => {
        const next = new Map(map);
        const prev = next.get(receiptId);
        next.set(receiptId, {
          data: prev?.data ?? null,
          isLoading: false,
          errorMessage: 'Kunde inte ladda kvittot.',
          isExtractingLineItems: prev?.isExtractingLineItems ?? false,
          extractLineItemsError: prev?.extractLineItemsError ?? null,
          isDeleting: prev?.isDeleting ?? false,
          deleteError: prev?.deleteError ?? null,
        });
        return next;
      });
    }
  }

  /**
   * Re-runs Document AI OCR (POST /receipts/:id/ocr with image), refetches details, and refreshes aggregates.
   */
  async reprocessReceiptOcr(receiptId: string, file: File): Promise<void> {
    const entry = this._receiptDetailsById().get(receiptId);
    if (entry?.isExtractingLineItems || entry?.isDeleting) {
      return;
    }
    this._receiptDetailsById.update((map) => {
      const next = new Map(map);
      const prev = next.get(receiptId);
      next.set(receiptId, {
        data: prev?.data ?? null,
        isLoading: prev?.isLoading ?? false,
        errorMessage: prev?.errorMessage ?? null,
        isExtractingLineItems: true,
        extractLineItemsError: null,
        isDeleting: prev?.isDeleting ?? false,
        deleteError: prev?.deleteError ?? null,
      });
      return next;
    });

    const seqAtStart = this.dashboardLoadSeq;
    const queryAtStart: DashboardQuery = { ...this._query() };

    try {
      const formData = new FormData();
      formData.append('receipt', file);
      await firstValueFrom(
        this.http.post<unknown>(`/api/receipts/${receiptId}/ocr`, formData),
      );
      const fresh = await this.pullReceiptDetails(receiptId);
      this._receiptDetailsById.update((map) => {
        const next = new Map(map);
        const prev = next.get(receiptId);
        next.set(receiptId, {
          data: fresh,
          isLoading: false,
          errorMessage: prev?.errorMessage ?? null,
          isExtractingLineItems: false,
          extractLineItemsError: prev?.extractLineItemsError ?? null,
          isDeleting: prev?.isDeleting ?? false,
          deleteError: prev?.deleteError ?? null,
        });
        return next;
      });
      void this.refreshDashboardIfUnchangedSince(seqAtStart, queryAtStart);
    } catch (error: unknown) {
      this._receiptDetailsById.update((map) => {
        const next = new Map(map);
        const prev = next.get(receiptId);
        next.set(receiptId, {
          data: prev?.data ?? null,
          isLoading: prev?.isLoading ?? false,
          errorMessage: prev?.errorMessage ?? null,
          isExtractingLineItems: false,
          extractLineItemsError: this.parseExtractLineItemsError(error),
          isDeleting: prev?.isDeleting ?? false,
          deleteError: prev?.deleteError ?? null,
        });
        return next;
      });
    }
  }

  /**
   * Runs OCR-based categorization for the receipt (POST /categorize), then refetches details
   * and refreshes dashboard aggregates.
   */
  async extractReceiptLineItems(receiptId: string): Promise<void> {
    const entry = this._receiptDetailsById().get(receiptId);
    if (entry?.isExtractingLineItems || entry?.isDeleting) {
      return;
    }
    this._receiptDetailsById.update((map) => {
      const next = new Map(map);
      const prev = next.get(receiptId);
      next.set(receiptId, {
        data: prev?.data ?? null,
        isLoading: prev?.isLoading ?? false,
        errorMessage: prev?.errorMessage ?? null,
        isExtractingLineItems: true,
        extractLineItemsError: null,
        isDeleting: prev?.isDeleting ?? false,
        deleteError: prev?.deleteError ?? null,
      });
      return next;
    });

    const seqAtExtractStart = this.dashboardLoadSeq;
    const queryAtExtractStart: DashboardQuery = { ...this._query() };

    try {
      await firstValueFrom(
        this.http.post<unknown>(`/api/receipts/${receiptId}/categorize`, {}),
      );
      const fresh = await this.pullReceiptDetails(receiptId);
      this._receiptDetailsById.update((map) => {
        const next = new Map(map);
        const prev = next.get(receiptId);
        next.set(receiptId, {
          data: fresh,
          isLoading: false,
          errorMessage: prev?.errorMessage ?? null,
          isExtractingLineItems: false,
          extractLineItemsError: prev?.extractLineItemsError ?? null,
          isDeleting: prev?.isDeleting ?? false,
          deleteError: prev?.deleteError ?? null,
        });
        return next;
      });
      void this.refreshDashboardIfUnchangedSince(
        seqAtExtractStart,
        queryAtExtractStart,
      );
    } catch (error: unknown) {
      this._receiptDetailsById.update((map) => {
        const next = new Map(map);
        const prev = next.get(receiptId);
        next.set(receiptId, {
          data: prev?.data ?? null,
          isLoading: prev?.isLoading ?? false,
          errorMessage: prev?.errorMessage ?? null,
          isExtractingLineItems: false,
          extractLineItemsError: this.parseExtractLineItemsError(error),
          isDeleting: prev?.isDeleting ?? false,
          deleteError: prev?.deleteError ?? null,
        });
        return next;
      });
    }
  }

  /**
   * Removes one category from a receipt line item, then refetches details and dashboard aggregates.
   */
  async removeLineItemCategory(
    receiptId: string,
    itemId: string,
    categoryKey: string,
  ): Promise<void> {
    const entry = this._receiptDetailsById().get(receiptId);
    if (entry?.isDeleting) {
      return;
    }

    const seqAtStart = this.dashboardLoadSeq;
    const queryAtStart: DashboardQuery = { ...this._query() };

    await firstValueFrom(
      this.http.delete(
        `/api/receipts/${receiptId}/items/${itemId}/categories/${encodeURIComponent(categoryKey)}`,
      ),
    );
    const fresh = await this.pullReceiptDetails(receiptId);
    this._receiptDetailsById.update((map) => {
      const next = new Map(map);
      const prev = next.get(receiptId);
      if (!prev) {
        return map;
      }
      next.set(receiptId, {
        data: fresh,
        isLoading: false,
        errorMessage: prev.errorMessage,
        isExtractingLineItems: prev.isExtractingLineItems,
        extractLineItemsError: prev.extractLineItemsError,
        isDeleting: prev.isDeleting,
        deleteError: prev.deleteError,
      });
      return next;
    });
    void this.refreshDashboardIfUnchangedSince(seqAtStart, queryAtStart);
  }

  async deleteReceipt(receiptId: string): Promise<void> {
    const entry = this._receiptDetailsById().get(receiptId);
    if (entry?.isDeleting) {
      return;
    }
    this._receiptDetailsById.update((map) => {
      const next = new Map(map);
      const prev = next.get(receiptId);
      next.set(receiptId, {
        data: prev?.data ?? null,
        isLoading: prev?.isLoading ?? false,
        errorMessage: prev?.errorMessage ?? null,
        isExtractingLineItems: prev?.isExtractingLineItems ?? false,
        extractLineItemsError: prev?.extractLineItemsError ?? null,
        isDeleting: true,
        deleteError: null,
      });
      return next;
    });

    try {
      await firstValueFrom(this.http.delete(`/api/receipts/${receiptId}`));
      this._receiptDetailsById.update((map) => {
        const next = new Map(map);
        next.delete(receiptId);
        return next;
      });
      this._dashboardData.update((rows) => {
        const list = rows as ReceiptRow[];
        return list.filter((r) => r.receiptId !== receiptId);
      });
    } catch (error: unknown) {
      this._receiptDetailsById.update((map) => {
        const next = new Map(map);
        const prev = next.get(receiptId);
        next.set(receiptId, {
          data: prev?.data ?? null,
          isLoading: prev?.isLoading ?? false,
          errorMessage: prev?.errorMessage ?? null,
          isExtractingLineItems: prev?.isExtractingLineItems ?? false,
          extractLineItemsError: prev?.extractLineItemsError ?? null,
          isDeleting: false,
          deleteError: this.parseDeleteReceiptError(error),
        });
        return next;
      });
    }
  }

  private async pullReceiptDetails(
    receiptId: string,
  ): Promise<ReceiptDetailsApi> {
    const response = await firstValueFrom(
      this.http.get<{ receipt: ReceiptDetailsApi }>(
        `/api/receipts/${receiptId}`,
      ),
    );
    return response.receipt;
  }

  private parseExtractLineItemsError(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const body = error.error as { message?: string } | undefined;
      if (body && typeof body.message === 'string' && body.message.trim()) {
        return body.message;
      }
      if (error.status === 0) {
        return 'Nätverksfel. Kontrollera anslutningen.';
      }
    }
    return 'Kunde inte extrahera radposter.';
  }

  private parseDeleteReceiptError(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const body = error.error as { message?: string } | undefined;
      if (body && typeof body.message === 'string' && body.message.trim()) {
        return body.message;
      }
      if (error.status === 0) {
        return 'Nätverksfel. Kontrollera anslutningen.';
      }
      if (error.status === 404) {
        return 'Kvitto hittades inte.';
      }
    }
    return 'Kunde inte ta bort kvittot.';
  }

  /**
   * Refetches dashboard rows without toggling the global loading flag.
   * Skips applying the result if the dashboard query or load generation changed meanwhile.
   */
  private async refreshDashboardIfUnchangedSince(
    seqAtStart: number,
    queryAtStart: DashboardQuery,
  ): Promise<void> {
    try {
      let params = new HttpParams()
        .set('interval', queryAtStart.interval)
        .set('mode', queryAtStart.mode)
        .set('view', queryAtStart.view)
        .set('year', String(queryAtStart.year));

      if (queryAtStart.interval === 'monthly' && queryAtStart.month != null) {
        params = params.set('month', String(queryAtStart.month));
      }

      const response = await firstValueFrom(
        this.http.get<{ data: unknown[] }>('/api/dashboard', { params }),
      );

      if (seqAtStart !== this.dashboardLoadSeq) {
        return;
      }
      if (!this.dashboardQueryEquals(queryAtStart, this._query())) {
        return;
      }

      this._dashboardData.set(response?.data ?? []);
    } catch {
      // Keep current dashboard data; user can change filters to retry.
    }
  }

  private dashboardQueryEquals(a: DashboardQuery, b: DashboardQuery): boolean {
    return (
      a.interval === b.interval &&
      a.mode === b.mode &&
      a.view === b.view &&
      a.year === b.year &&
      a.month === b.month
    );
  }

  private clearReceiptDetails(): void {
    this._receiptDetailsById.set(new Map());
  }
}
