import { CommonModule } from '@angular/common';
import { Component, computed, inject, type OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableModule } from '@angular/material/table';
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
    MatButtonModule,
    MatCardModule,
    DashboardFiltersComponent,
    DashboardReceiptDetailsComponent,
    MatProgressSpinnerModule,
    MatTableModule,
    MatTabsModule,
    NgApexchartsModule,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  protected readonly dashboard = inject(DashboardStoreService);

  protected readonly newReceiptId =
    this.route.snapshot.queryParamMap.get('receiptId');

  protected readonly receiptColumns = [
    'merchantName',
    'purchasedAt',
    'value',
    'actions',
  ];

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
    void this.dashboard.loadDashboard();
  }
}
