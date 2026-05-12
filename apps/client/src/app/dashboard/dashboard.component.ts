import { CommonModule } from '@angular/common';
import { Component, inject, type OnInit } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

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
  imports: [CommonModule],
  template: `
    <div class="dashboard-view">
      <h1>Översikt</h1>

      @if (newReceiptId) {
        <p class="upload-message upload-message--success">
          Nytt kvitto bearbetat: <strong>{{ newReceiptId }}</strong>
        </p>
      }

      <section class="dashboard-controls">
        <label>
          <span>Intervall</span>
          <select [value]="query.interval" (change)="onIntervalChange($event)">
            <option value="monthly">Månad</option>
            <option value="yearly">År</option>
          </select>
        </label>

        <label>
          <span>Läge</span>
          <select [value]="query.mode" (change)="onModeChange($event)">
            <option value="amount">Belopp (SEK)</option>
            <option value="percentage">Procent (%)</option>
          </select>
        </label>

        <label>
          <span>Vy</span>
          <select [value]="query.view" (change)="onViewChange($event)">
            <option value="receipt">Per kvitto</option>
            <option value="category">Per kategori</option>
            <option value="trend">Trend över tid</option>
          </select>
        </label>

        <label>
          <span>År</span>
          <input
            type="number"
            [value]="query.year"
            min="2000"
            max="2100"
            (change)="onYearChange($event)"
          />
        </label>

        @if (query.interval === 'monthly') {
          <label>
            <span>Månad</span>
            <select [value]="query.month" (change)="onMonthChange($event)">
              @for (m of monthOptions; track m.value) {
                <option [value]="m.value">{{ m.label }}</option>
              }
            </select>
          </label>
        }

        <div class="dashboard-actions">
          <button type="button" (click)="loadDashboard()" [disabled]="isLoading">Uppdatera</button>
        </div>
      </section>

      @if (isLoading) {
        <p>Laddar dashboard...</p>
      }

      @if (errorMessage) {
        <p class="upload-message upload-message--error">{{ errorMessage }}</p>
      }

      @if (!isLoading && !errorMessage) {
        @if (dashboardData.length === 0) {
          <p>Ingen data för valda filter ännu.</p>
        }

        @if (query.view === 'receipt') {
          <table class="dashboard-table">
            <thead>
              <tr>
                <th>Butik</th>
                <th>Datum</th>
                <th class="right">Värde</th>
                <th class="right">Visa</th>
              </tr>
            </thead>
            <tbody>
              @for (row of receiptRows; track row.receiptId) {
                <tr>
                  <td>{{ row.merchantName }}</td>
                  <td>{{ formatDateStr(row.purchasedAt) }}</td>
                  <td class="right">{{ formatValue(row.value) }}</td>
                  <td class="right">
                    <button
                      type="button"
                      (click)="loadReceiptDetails(row.receiptId)"
                      [disabled]="isReceiptDetailsLoading && selectedReceiptId === row.receiptId"
                    >
                      Visa kvitto
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>

          @if (selectedReceiptId) {
            <section class="receipt-details">
              <h2>Kvitto {{ selectedReceiptId }}</h2>
              @if (isReceiptDetailsLoading) {
                <p>Laddar kvittodetaljer...</p>
              } @else {
                @if (receiptDetailsError) {
                  <p class="upload-message upload-message--error">{{ receiptDetailsError }}</p>
                } @else {
                  <label>
                    <span>Rå OCR-text</span>
                    <textarea
                      class="receipt-details__ocr"
                      [value]="selectedReceiptRawOcrText || 'Ingen OCR-text tillgänglig.'"
                      readonly
                      rows="10"
                    ></textarea>
                  </label>
                }
              }
            </section>
          }
        }

        @if (query.view === 'category') {
          <table class="dashboard-table">
            <thead>
              <tr>
                <th>Kategori</th>
                <th class="right">Värde</th>
              </tr>
            </thead>
            <tbody>
              @for (row of categoryRows; track row.key) {
                <tr>
                  <td>{{ row.displayNameSv }}</td>
                  <td class="right">{{ formatValue(row.value) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }

        @if (query.view === 'trend') {
          <div class="trend-chart">
            @for (bucket of trendBuckets; track bucket.label) {
              <div class="trend-row">
                <div class="trend-label">{{ bucket.label }}</div>
                <div class="trend-bar">
                  <div
                    class="trend-bar__fill"
                    [style.width.%]="trendMaxValue ? (bucket.value / trendMaxValue) * 100 : 0"
                  ></div>
                </div>
                <div class="trend-value right">{{ formatValue(bucket.value) }}</div>
              </div>
            }
          </div>
        }
      }

      <button type="button" (click)="goToUpload()" class="dashboard-back">
        Ladda upp ett till kvitto
      </button>
    </div>
  `,
})
export class DashboardComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);

  protected readonly newReceiptId = this.route.snapshot.queryParamMap.get('receiptId');

  protected isLoading = false;
  protected errorMessage: string | null = null;

  protected currencyFormatter = new Intl.NumberFormat('sv-SE', {
    style: 'currency',
    currency: 'SEK',
    maximumFractionDigits: 2,
  });

  protected query: {
    interval: 'monthly' | 'yearly';
    mode: 'amount' | 'percentage';
    view: 'receipt' | 'category' | 'trend';
    year: number;
    month?: number;
  } = {
    interval: 'monthly',
    mode: 'amount',
    view: 'category',
    year: new Date().getUTCFullYear(),
    month: new Date().getUTCMonth() + 1,
  };

  protected monthOptions: Array<{ value: number; label: string }> = [
    { value: 1, label: 'Januari' },
    { value: 2, label: 'Februari' },
    { value: 3, label: 'Mars' },
    { value: 4, label: 'April' },
    { value: 5, label: 'Maj' },
    { value: 6, label: 'Juni' },
    { value: 7, label: 'Juli' },
    { value: 8, label: 'Augusti' },
    { value: 9, label: 'September' },
    { value: 10, label: 'Oktober' },
    { value: 11, label: 'November' },
    { value: 12, label: 'December' },
  ];

  protected dashboardData: unknown[] = [];
  protected selectedReceiptId: string | null = null;
  protected selectedReceiptRawOcrText: string | null = null;
  protected isReceiptDetailsLoading = false;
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
    const values = (this.dashboardData as Array<{ value: number }>).map((x) => x.value);
    return Math.max(...values);
  }

  ngOnInit(): void {
    // Kick off first load once component is initialized.
    void this.loadDashboard();
  }

  goToUpload(): void {
    void this.router.navigateByUrl('/scan');
  }

  protected async loadDashboard(): Promise<void> {
    this.isLoading = true;
    this.errorMessage = null;

    try {
      let params = new HttpParams()
        .set('interval', this.query.interval)
        .set('mode', this.query.mode)
        .set('view', this.query.view)
        .set('year', String(this.query.year));

      if (this.query.interval === 'monthly' && this.query.month) {
        params = params.set('month', String(this.query.month));
      }

      const response = await firstValueFrom(
        this.http.get<{ data: unknown[] }>('/api/dashboard', { params })
      );

      this.dashboardData = response?.data ?? [];
      if (this.query.view !== 'receipt') {
        this.clearReceiptDetails();
      }
    } catch {
      this.errorMessage = 'Kunde inte ladda översikten.';
    } finally {
      this.isLoading = false;
    }
  }

  protected onIntervalChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as 'monthly' | 'yearly';
    this.query.interval = value;
    if (value === 'yearly') {
      delete this.query.month;
    } else if (!this.query.month) {
      this.query.month = new Date().getUTCMonth() + 1;
    }
    void this.loadDashboard();
  }

  protected onModeChange(event: Event): void {
    this.query.mode = (event.target as HTMLSelectElement).value as 'amount' | 'percentage';
    void this.loadDashboard();
  }

  protected onViewChange(event: Event): void {
    this.query.view = (event.target as HTMLSelectElement).value as 'receipt' | 'category' | 'trend';
    if (this.query.view !== 'receipt') {
      this.clearReceiptDetails();
    }
    void this.loadDashboard();
  }

  protected onYearChange(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.query.year = Number.isFinite(value) ? value : this.query.year;
    void this.loadDashboard();
  }

  protected onMonthChange(event: Event): void {
    const value = Number((event.target as HTMLSelectElement).value);
    this.query.month = value;
    void this.loadDashboard();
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
    this.isReceiptDetailsLoading = true;
    this.receiptDetailsError = null;
    this.selectedReceiptRawOcrText = null;

    try {
      const response = await firstValueFrom(
        this.http.get<{ receipt: ReceiptDetails }>(`/api/receipts/${receiptId}`)
      );
      this.selectedReceiptRawOcrText = response.receipt.rawOcrText;
    } catch {
      this.receiptDetailsError = 'Kunde inte ladda kvittot.';
    } finally {
      this.isReceiptDetailsLoading = false;
    }
  }

  private clearReceiptDetails(): void {
    this.selectedReceiptId = null;
    this.selectedReceiptRawOcrText = null;
    this.isReceiptDetailsLoading = false;
    this.receiptDetailsError = null;
  }
}
