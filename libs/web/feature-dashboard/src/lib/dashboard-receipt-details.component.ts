import { CommonModule } from '@angular/common';
import { Component, Input, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableModule } from '@angular/material/table';

import {
  DashboardStoreService,
  formatSek,
  type DashboardReceiptDetails,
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
  ],
  templateUrl: './dashboard-receipt-details.component.html',
  styleUrl: './dashboard-receipt-details.component.scss',
})
export class DashboardReceiptDetailsComponent {
  private readonly dashboard = inject(DashboardStoreService);

  /** Whole SEK for line amounts; same rules as {@link DashboardStoreService.formatValue} in amount mode. */
  protected readonly formatSek = formatSek;

  @Input({ required: true }) receipt!: DashboardReceiptDetails;

  protected readonly lineItemColumns: string[] = [
    'name',
    'quantity',
    'unitPrice',
    'totalPrice',
  ];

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

  /** POST /categorize — first-time extraction or re-run from header. */
  protected runCategorization(): void {
    void this.dashboard.extractReceiptLineItems(this.receipt.id);
  }
}
