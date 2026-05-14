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
import { MatExpansionModule } from '@angular/material/expansion';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { NgApexchartsModule } from 'ng-apexcharts';
import type {
  ApexAxisChartSeries,
  ApexChart,
  ApexDataLabels,
  ApexGrid,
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
    MatExpansionModule,
    DashboardFiltersComponent,
    DashboardReceiptDetailsComponent,
    MatProgressSpinnerModule,
    MatTabsModule,
    NgApexchartsModule,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly dashboard = inject(DashboardStoreService);

  /** From `?receiptId=` (e.g. after scan); updates when query params change. */
  protected readonly newReceiptId = signal<string | null>(
    this.route.snapshot.queryParamMap.get('receiptId'),
  );

  /** Category view: vertical bar chart (categories on X, amount on Y). */
  protected readonly categoryBarSeries = computed((): ApexAxisChartSeries => {
    const rows = this.dashboard.categoryRows();
    return [{ name: 'Värde', data: rows.map((r) => r.value) }];
  });

  protected readonly categoryBarChart = computed(
    (): ApexChart => ({
      type: 'bar',
      height: 380,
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
        borderRadius: 4,
        columnWidth: '55%',
        dataLabels: {
          position: 'top',
        },
      },
    }),
  );

  protected readonly categoryBarDataLabels = computed((): ApexDataLabels => {
    const store = this.dashboard;
    return {
      enabled: true,
      formatter: (val: string | number | (string | number)[]) => {
        const num = Array.isArray(val) ? Number(val[0]) : Number(val);
        return store.formatValue(num);
      },
      offsetY: -22,
      style: {
        fontSize: '12px',
        fontWeight: 500,
        colors: ['var(--mat-sys-on-surface, #1f2937)'],
      },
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
    const rows = this.dashboard.categoryRows();
    return {
      categories: rows.map((r) => r.displayNameSv),
      labels: {
        trim: true,
        maxHeight: 120,
        rotate: -35,
        rotateAlways: rows.length > 6,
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
