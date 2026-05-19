import { CommonModule } from '@angular/common';
import {
  Component,
  DestroyRef,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { DashboardStoreService } from 'web-data-access';

import { DashboardCategoryViewComponent } from './dashboard-category-view.component';
import { DashboardFiltersComponent } from './dashboard-filters.component';
import { ReceiptCardComponent } from './receipt-card.component';

@Component({
  selector: 'app-dashboard',
  imports: [
    CommonModule,
    MatCardModule,
    DashboardFiltersComponent,
    DashboardCategoryViewComponent,
    ReceiptCardComponent,
    MatProgressSpinnerModule,
  ],
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly dashboard = inject(DashboardStoreService);

  /** From `?receiptId=` (e.g. after scan); updates when query params change. */
  protected readonly newReceiptId = signal<string | null>(
    this.route.snapshot.queryParamMap.get('receiptId'),
  );

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        this.newReceiptId.set(params.get('receiptId'));
        const yearStr = params.get('year');
        const monthStr = params.get('month');
        const q = this.dashboard.query();
        if (yearStr) {
          const year = Number.parseInt(yearStr, 10);
          const month = monthStr
            ? Number.parseInt(monthStr, 10)
            : (q.month ?? new Date().getUTCMonth() + 1);
          if (
            Number.isFinite(year) &&
            year >= 2000 &&
            year <= 2100 &&
            Number.isFinite(month) &&
            month >= 1 &&
            month <= 12
          ) {
            const samePeriod =
              q.year === year &&
              (q.interval !== 'monthly' || q.month === month);
            if (!samePeriod) {
              this.dashboard.onQueryChange({
                ...q,
                year,
                ...(q.interval === 'monthly' ? { month } : {}),
              });
              return;
            }
          }
        }
        void this.dashboard.loadDashboard();
      });
  }
}
