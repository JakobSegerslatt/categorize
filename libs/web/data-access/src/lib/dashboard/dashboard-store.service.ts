import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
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

type CategoryRow = {
  key: string;
  displayNameSv: string;
  value: number;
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

  private readonly _selectedReceiptId = signal<string | null>(null);
  private readonly _selectedReceiptData = signal<ReceiptDetailsApi | null>(null);
  private readonly _isReceiptDetailsLoading = signal(false);
  private readonly _receiptDetailsError = signal<string | null>(null);
  private readonly _isReceiptLineItemsExtracting = signal(false);
  private readonly _receiptExtractLineItemsError = signal<string | null>(null);

  private dashboardLoadSeq = 0;
  private dashboardLoadsInFlight = 0;

  readonly query = this._query.asReadonly();
  readonly dashboardData = this._dashboardData.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();
  readonly errorMessage = this._errorMessage.asReadonly();

  readonly selectedReceipt = computed((): DashboardReceiptDetails | null => {
    const id = this._selectedReceiptId();
    if (!id) {
      return null;
    }
    const data = this._selectedReceiptData();
    return {
      id,
      merchantName: data?.merchantName ?? null,
      purchasedAt: data?.purchasedAt ?? null,
      rawOcrText: data?.rawOcrText ?? null,
      currency: data?.currency ?? null,
      items: data?.items ?? [],
      isLoading: this._isReceiptDetailsLoading(),
      errorMessage: this._receiptDetailsError(),
      isExtractingLineItems: this._isReceiptLineItemsExtracting(),
      extractLineItemsError: this._receiptExtractLineItemsError(),
    };
  });

  readonly receiptRows = computed(() => {
    if (this._query().view !== 'receipt') {
      return [] as ReceiptRow[];
    }
    return this._dashboardData() as ReceiptRow[];
  });

  readonly categoryRows = computed(() => {
    if (this._query().view !== 'category') {
      return [] as CategoryRow[];
    }
    return this._dashboardData() as CategoryRow[];
  });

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

  readonly viewTabIndex = computed(() => {
    switch (this._query().view) {
      case 'receipt':
        return 0;
      case 'category':
        return 1;
      case 'trend':
        return 2;
      default:
        return 0;
    }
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

  onViewTabChange(index: number): void {
    const viewByIndex: Array<DashboardQuery['view']> = [
      'receipt',
      'category',
      'trend',
    ];
    const view = viewByIndex[index];
    if (!view || view === this._query().view) {
      return;
    }
    this.onQueryChange({ ...this._query(), view });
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

  async loadReceiptDetails(receiptId: string): Promise<void> {
    this._selectedReceiptId.set(receiptId);
    this._selectedReceiptData.set(null);
    this._isReceiptDetailsLoading.set(true);
    this._receiptDetailsError.set(null);
    this._receiptExtractLineItemsError.set(null);

    try {
      this._selectedReceiptData.set(await this.pullReceiptDetails(receiptId));
    } catch {
      this._receiptDetailsError.set('Kunde inte ladda kvittot.');
    } finally {
      this._isReceiptDetailsLoading.set(false);
    }
  }

  /**
   * Runs OCR-based categorization for the receipt (POST /categorize), then refetches details
   * and refreshes dashboard aggregates.
   */
  async extractReceiptLineItems(receiptId: string): Promise<void> {
    if (this._isReceiptLineItemsExtracting()) {
      return;
    }
    if (this._selectedReceiptId() !== receiptId) {
      return;
    }
    this._isReceiptLineItemsExtracting.set(true);
    this._receiptExtractLineItemsError.set(null);

    const seqAtExtractStart = this.dashboardLoadSeq;
    const queryAtExtractStart: DashboardQuery = { ...this._query() };

    try {
      await firstValueFrom(
        this.http.post<unknown>(`/api/receipts/${receiptId}/categorize`, {}),
      );
      const fresh = await this.pullReceiptDetails(receiptId);
      if (this._selectedReceiptId() === receiptId) {
        this._selectedReceiptData.set(fresh);
      }
      void this.refreshDashboardIfUnchangedSince(seqAtExtractStart, queryAtExtractStart);
    } catch (error: unknown) {
      this._receiptExtractLineItemsError.set(this.parseExtractLineItemsError(error));
    } finally {
      this._isReceiptLineItemsExtracting.set(false);
    }
  }

  private async pullReceiptDetails(receiptId: string): Promise<ReceiptDetailsApi> {
    const response = await firstValueFrom(
      this.http.get<{ receipt: ReceiptDetailsApi }>(`/api/receipts/${receiptId}`),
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
    this._selectedReceiptId.set(null);
    this._selectedReceiptData.set(null);
    this._isReceiptDetailsLoading.set(false);
    this._receiptDetailsError.set(null);
    this._isReceiptLineItemsExtracting.set(false);
    this._receiptExtractLineItemsError.set(null);
  }
}
