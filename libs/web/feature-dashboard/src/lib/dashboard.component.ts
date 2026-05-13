import { CommonModule } from '@angular/common';
import { Component, inject, signal, type OnInit } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { firstValueFrom } from 'rxjs';

import { DashboardFiltersComponent } from './dashboard-filters.component';
import { DashboardReceiptDetailsComponent } from './dashboard-receipt-details.component';
import type { DashboardQuery } from './dashboard-query.model';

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

type ReceiptDetails = {
  id: string;
  merchantName: string | null;
  purchasedAt: string | null;
  rawOcrText: string | null;
};

@Component({
  selector: 'app-dashboard',
  imports: [
    CommonModule,
    MatButtonModule,
    MatCardModule,
    DashboardFiltersComponent,
    DashboardReceiptDetailsComponent,
    MatProgressSpinnerModule,
    MatTableModule,
    MatTabsModule,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly http = inject(HttpClient);

  protected readonly newReceiptId =
    this.route.snapshot.queryParamMap.get('receiptId');

  protected readonly receiptColumns = [
    'merchantName',
    'purchasedAt',
    'value',
    'actions',
  ];
  protected readonly categoryColumns = ['displayNameSv', 'value'];

  protected readonly receiptDataSource = new MatTableDataSource<ReceiptRow>([]);
  protected readonly categoryDataSource = new MatTableDataSource<CategoryRow>(
    [],
  );

  readonly isLoading = signal(false);
  protected errorMessage: string | null = null;

  /** Monotonic id so stale HTTP completions (overlapping loads) never apply or clear loading incorrectly. */
  private dashboardLoadSeq = 0;
  private dashboardLoadsInFlight = 0;

  protected currencyFormatter = new Intl.NumberFormat('sv-SE', {
    style: 'currency',
    currency: 'SEK',
    maximumFractionDigits: 2,
  });

  protected query: DashboardQuery = {
    interval: 'monthly',
    mode: 'amount',
    view: 'receipt',
    year: new Date().getUTCFullYear(),
    month: new Date().getUTCMonth() + 1,
  };

  protected dashboardData: unknown[] = [];
  protected selectedReceiptId: string | null = null;
  protected selectedReceiptRawOcrText: string | null = null;
  readonly isReceiptDetailsLoading = signal(false);
  protected receiptDetailsError: string | null = null;

  protected get receiptRows(): Array<{
    receiptId: string;
    merchantName: string;
    purchasedAt: string;
    value: number;
  }> {
    return this.dashboardData as ReceiptRow[];
  }

  protected get categoryRows(): Array<{
    key: string;
    displayNameSv: string;
    value: number;
  }> {
    return this.dashboardData as CategoryRow[];
  }

  protected get trendBuckets(): Array<{
    label: string;
    value: number;
  }> {
    return this.dashboardData as TrendBucket[];
  }

  protected get trendMaxValue(): number {
    if (!this.dashboardData.length) return 0;
    const values = (this.dashboardData as Array<{ value: number }>)
      .map((x) => x.value)
      .filter((v) => Number.isFinite(v));
    if (!values.length) return 0;
    return Math.max(...values);
  }

  ngOnInit(): void {
    void this.loadDashboard();
  }

  protected async loadDashboard(): Promise<void> {
    const seq = ++this.dashboardLoadSeq;
    this.dashboardLoadsInFlight++;
    this.isLoading.set(this.dashboardLoadsInFlight > 0);
    this.errorMessage = null;

    try {
      let params = new HttpParams()
        .set('interval', this.query.interval)
        .set('mode', this.query.mode)
        .set('view', this.query.view)
        .set('year', String(this.query.year));

      if (this.query.interval === 'monthly' && this.query.month != null) {
        params = params.set('month', String(this.query.month));
      }

      const response = await firstValueFrom(
        this.http.get<{ data: unknown[] }>('/api/dashboard', { params }),
      );

      if (seq !== this.dashboardLoadSeq) {
        return;
      }

      this.dashboardData = response?.data ?? [];
      this.syncTableDataSources();
      if (this.query.view !== 'receipt') {
        this.clearReceiptDetails();
      }
    } catch {
      if (seq !== this.dashboardLoadSeq) {
        return;
      }
      this.errorMessage = 'Kunde inte ladda översikten.';
    } finally {
      this.dashboardLoadsInFlight--;
      this.isLoading.set(this.dashboardLoadsInFlight > 0);
    }
  }

  private syncTableDataSources(): void {
    if (this.query.view === 'receipt') {
      this.receiptDataSource.data = this.receiptRows;
    } else {
      this.receiptDataSource.data = [];
    }
    if (this.query.view === 'category') {
      this.categoryDataSource.data = this.categoryRows;
    } else {
      this.categoryDataSource.data = [];
    }
  }

  protected onDashboardQueryChange(next: DashboardQuery): void {
    const prevView = this.query.view;
    this.query = next;
    if (prevView !== next.view && next.view !== 'receipt') {
      this.clearReceiptDetails();
    }
    void this.loadDashboard();
  }

  protected get viewTabIndex(): number {
    switch (this.query.view) {
      case 'receipt':
        return 0;
      case 'category':
        return 1;
      case 'trend':
        return 2;
      default:
        return 0;
    }
  }

  protected onViewTabChange(index: number): void {
    const viewByIndex: Array<DashboardQuery['view']> = [
      'receipt',
      'category',
      'trend',
    ];
    const view = viewByIndex[index];
    if (!view || view === this.query.view) {
      return;
    }
    this.onDashboardQueryChange({ ...this.query, view });
  }

  protected formatValue(value: number): string {
    if (this.query.mode === 'percentage') {
      return `${value.toFixed(1)}%`;
    }
    return this.currencyFormatter.format(value);
  }

  protected formatDateStr(iso: string): string {
    try {
      const date = iso ? new Date(iso) : null;
      if (!date) return '';
      return date.toLocaleDateString('sv-SE');
    } catch {
      return iso ?? '';
    }
  }

  protected async loadReceiptDetails(receiptId: string): Promise<void> {
    this.selectedReceiptId = receiptId;
    this.isReceiptDetailsLoading.set(true);
    this.receiptDetailsError = null;
    this.selectedReceiptRawOcrText = null;

    try {
      const response = await firstValueFrom(
        this.http.get<{ receipt: ReceiptDetails }>(
          `/api/receipts/${receiptId}`,
        ),
      );
      this.selectedReceiptRawOcrText = response.receipt.rawOcrText;
    } catch {
      this.receiptDetailsError = 'Kunde inte ladda kvittot.';
    } finally {
      this.isReceiptDetailsLoading.set(false);
    }
  }

  private clearReceiptDetails(): void {
    this.selectedReceiptId = null;
    this.selectedReceiptRawOcrText = null;
    this.isReceiptDetailsLoading.set(false);
    this.receiptDetailsError = null;
  }
}
