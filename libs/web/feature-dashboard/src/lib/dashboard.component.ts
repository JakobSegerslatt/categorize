import { CommonModule } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { NgApexchartsModule } from 'ng-apexcharts';
import type {
  ApexAxisChartSeries,
  ApexChart,
  ApexDataLabels,
  ApexGrid,
  ApexLegend,
  ApexPlotOptions,
  ApexTooltip,
  ApexXAxis,
  ApexYAxis,
} from 'ng-apexcharts';

import { DashboardStoreService } from 'web-data-access';

import { DashboardFiltersComponent } from './dashboard-filters.component';
import { ReceiptCardComponent } from './receipt-card.component';

@Component({
  selector: 'app-dashboard',
  imports: [
    CommonModule,
    MatCardModule,
    DashboardFiltersComponent,
    ReceiptCardComponent,
    MatProgressSpinnerModule,
    NgApexchartsModule,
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

  /** Category view: stacked vertical bars (taxonomy parent on X, subcategories as stack segments). */
  protected readonly categoryBarSeries = computed((): ApexAxisChartSeries => {
    const stack = this.dashboard.categoryStackChart();
    if (!stack) {
      return [];
    }
    return stack.series.map((s) => ({
      name: s.displayNameSv,
      data: s.data,
    }));
  });

  protected readonly categoryBarChart = computed(
    (): ApexChart => ({
      type: 'bar',
      height: 420,
      stacked: true,
      fontFamily: 'inherit',
      foreColor: 'var(--mat-sys-on-surface-variant, #64748b)',
      toolbar: { show: false },
      zoom: { enabled: false },
    }),
  );

  /** Theme-aligned palette for stacked category bars (cycles if more series). */
  protected readonly categoryBarColors = computed((): string[] => [
    'var(--mat-sys-primary)',
    'var(--mat-sys-tertiary)',
    'var(--mat-sys-primary-container)',
    'var(--mat-sys-tertiary-container)',
    'var(--mat-sys-secondary)',
    'var(--mat-sys-secondary-container)',
    'color-mix(in srgb, var(--mat-sys-primary) 65%, var(--mat-sys-tertiary) 35%)',
    'color-mix(in srgb, var(--mat-sys-tertiary) 55%, var(--mat-sys-primary) 45%)',
  ]);

  protected readonly categoryBarPlotOptions = computed(
    (): ApexPlotOptions => ({
      bar: {
        horizontal: false,
        borderRadius: 2,
        columnWidth: '58%',
        dataLabels: {
          position: 'center',
        },
      },
    }),
  );

  protected readonly categoryBarLegend = computed(
    (): ApexLegend => ({
      position: 'bottom',
      horizontalAlign: 'center',
      fontSize: '12px',
      offsetY: 4,
      markers: { size: 10, offsetX: -2 },
    }),
  );

  protected readonly categoryBarDataLabels = computed((): ApexDataLabels => {
    return {
      enabled: false,
    };
  });

  protected readonly categoryBarGrid = computed(
    (): ApexGrid => ({
      padding: {
        top: 24,
      },
    }),
  );

  protected readonly categoryBarXaxis = computed((): ApexXAxis => {
    const stack = this.dashboard.categoryStackChart();
    const parents = stack?.parents ?? [];
    return {
      categories: parents.map((p) => p.displayNameSv),
      labels: {
        trim: true,
        maxHeight: 120,
        rotate: -35,
        rotateAlways: parents.length > 6,
      },
    };
  });

  protected readonly categoryBarYaxis = computed((): ApexYAxis => {
    const store = this.dashboard;
    return {
      title: {
        text:
          store.query().mode === 'percentage'
            ? 'Andel (%)'
            : 'Värde',
      },
      labels: {
        formatter: (val: string | number) => {
          return store.formatValue(Number(val));
        },
      },
    };
  });

  protected readonly categoryBarTooltip = computed((): ApexTooltip => {
    const store = this.dashboard;
    return {
      y: {
        formatter: (val: number) => store.formatValue(val),
      },
    };
  });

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
            : q.month ?? new Date().getUTCMonth() + 1;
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
