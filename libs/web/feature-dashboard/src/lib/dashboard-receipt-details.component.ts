import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  ViewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableModule } from '@angular/material/table';

import {
  DashboardStoreService,
  formatSek,
  type DashboardReceiptExpenseCategorization,
} from 'web-data-access';

@Component({
  selector: 'app-dashboard-receipt-details',
  imports: [
    CommonModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatExpansionModule,
    MatChipsModule,
    MatTableModule,
    MatIconModule,
    MatMenuModule,
  ],
  templateUrl: './dashboard-receipt-details.component.html',
  styleUrl: './dashboard-receipt-details.component.scss',
})
export class DashboardReceiptDetailsComponent {
  protected readonly dashboard = inject(DashboardStoreService);

  @ViewChild('ocrFileInput') private readonly ocrFileInput?: ElementRef<HTMLInputElement>;

  readonly receiptId = input.required<string>();
  readonly summaryMerchant = input.required<string>();
  readonly summaryPurchasedAt = input.required<string>();
  readonly summaryValue = input.required<number>();

  protected readonly receipt = computed(() =>
    this.dashboard.receiptDetailsFor(this.receiptId()),
  );

  protected readonly cardTitleText = computed(() => {
    const r = this.receipt();
    const fromApi = r.merchantName?.trim();
    if (fromApi && r.detailsFetchCompleted && !r.errorMessage) {
      return fromApi;
    }
    const fromSummary = this.summaryMerchant().trim();
    return fromSummary || null;
  });

  protected readonly cardSubtitleText = computed(() => {
    const r = this.receipt();
    const iso = r.purchasedAt ?? this.summaryPurchasedAt();
    if (!iso?.trim()) {
      return null;
    }
    return this.formatPurchasedAt(iso);
  });

  /** Whole SEK for line amounts; same rules as {@link DashboardStoreService.formatValue} in amount mode. */
  protected readonly formatSek = formatSek;

  protected readonly lineItemColumns: string[] = [
    'name',
    'quantity',
    'unitPrice',
    'totalPrice',
  ];

  protected onDetailSectionOpened(): void {
    void this.dashboard.ensureReceiptDetailsLoaded(this.receiptId());
  }

  protected formatPurchasedAt(iso: string | null): string {
    if (!iso) {
      return '';
    }
    try {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) {
        return iso;
      }
      return date.toLocaleDateString('sv-SE');
    } catch {
      return iso;
    }
  }

  protected formatQuantity(value: number): string {
    if (Number.isInteger(value)) {
      return String(value);
    }
    return value.toLocaleString('sv-SE', { maximumFractionDigits: 3 });
  }

  protected categoryChipTitle(
    c: DashboardReceiptExpenseCategorization,
  ): string {
    const pct = Math.round(c.confidence * 100);
    return `${c.displayNameSv} (${pct} %)`;
  }

  /** Stable index 0–7 from category key for chip color variants. */
  protected categoryChipToneIndex(
    c: DashboardReceiptExpenseCategorization,
  ): number {
    let h = 0;
    for (let i = 0; i < c.key.length; i++) {
      h = (Math.imul(31, h) + c.key.charCodeAt(i)) | 0;
    }
    return ((h % 8) + 8) % 8;
  }

  protected extractLineItems(): void {
    this.runCategorization();
  }

  /** POST /categorize — first-time extraction or re-run from actions menu. */
  protected runCategorization(): void {
    void this.dashboard.extractReceiptLineItems(this.receiptId());
  }

  /** Opens file picker; chosen image is sent to POST /receipts/:id/ocr. */
  protected openOcrFilePicker(): void {
    this.ocrFileInput?.nativeElement.click();
  }

  protected onOcrFileSelected(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (!file) {
      return;
    }
    void this.dashboard.reprocessReceiptOcr(this.receiptId(), file);
  }
}
