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
import { MatTabsModule } from '@angular/material/tabs';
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
import { DashboardReceiptDetailsComponent } from './dashboard-receipt-details.component';

@Component({
  selector: 'app-dashboard',
  imports: [
    CommonModule,
    MatCardModule,
    DashboardFiltersComponent,
    DashboardReceiptDetailsComponent,
    MatProgressSpinnerModule,
    MatTabsModule,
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
        void this.dashboard.loadDashboard();
      });
  }
}
