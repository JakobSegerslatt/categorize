import { CommonModule } from '@angular/common';
import {
  animate,
  style,
  transition,
  trigger,
} from '@angular/animations';
import {
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import {
  categoryChartPeriodTotal,
  categoryRowsForPath,
  DashboardStoreService,
  type DashboardCategoryDrillCrumb,
  type DashboardCategoryRow,
} from 'web-data-access';

import {
  categoryMaterialIcon,
  categoryToneIndex,
} from './category-icon.util';

@Component({
  selector: 'app-dashboard-category-view',
  imports: [CommonModule, MatButtonModule, MatIconModule],
  templateUrl: './dashboard-category-view.component.html',
  styleUrl: './dashboard-category-view.component.scss',
  animations: [
    trigger('categoryPanel', [
      transition(':increment', [
        style({ opacity: 0, transform: 'translate3d(0.75rem, 0, 0)' }),
        animate(
          '240ms cubic-bezier(0.4, 0, 0.2, 1)',
          style({ opacity: 1, transform: 'translate3d(0, 0, 0)' }),
        ),
      ]),
      transition(':decrement', [
        style({ opacity: 0, transform: 'translate3d(-0.75rem, 0, 0)' }),
        animate(
          '240ms cubic-bezier(0.4, 0, 0.2, 1)',
          style({ opacity: 1, transform: 'translate3d(0, 0, 0)' }),
        ),
      ]),
    ]),
  ],
})
export class DashboardCategoryViewComponent {
  private readonly dashboard = inject(DashboardStoreService);

  private readonly drillPath = signal<readonly DashboardCategoryDrillCrumb[]>([]);

  protected readonly stack = this.dashboard.categoryStackChart;

  protected readonly periodTotal = computed(() => {
    const chart = this.stack();
    if (!chart) {
      return 0;
    }
    return categoryChartPeriodTotal(chart);
  });

  protected readonly rows = computed((): DashboardCategoryRow[] => {
    const chart = this.stack();
    if (!chart) {
      return [];
    }
    return categoryRowsForPath(chart, this.drillPath());
  });

  protected readonly breadcrumbs = this.drillPath.asReadonly();
  protected readonly atRoot = computed(() => this.drillPath().length === 0);

  /** Animation state: deeper level on increment, shallower on decrement. */
  protected readonly drillDepth = computed(() => this.drillPath().length);

  constructor() {
    effect(() => {
      this.stack();
      this.drillPath.set([]);
    });
  }

  protected shareOfPeriod(value: number): number {
    const total = this.periodTotal();
    if (total <= 0) {
      return 0;
    }
    return (value / total) * 100;
  }

  protected formatValue(value: number): string {
    return this.dashboard.formatValue(value);
  }

  protected iconFor(key: string): string {
    return categoryMaterialIcon(key);
  }

  protected toneFor(key: string): number {
    return categoryToneIndex(key);
  }

  protected navigateToRoot(): void {
    this.drillPath.set([]);
  }

  protected navigateToCrumb(index: number): void {
    this.drillPath.update((path) => path.slice(0, index + 1));
  }

  protected onRowActivate(row: DashboardCategoryRow): void {
    if (!row.hasChildren) {
      return;
    }
    const chart = this.stack();
    if (!chart) {
      return;
    }
    const parentIndex = chart.parents.findIndex((p) => p.key === row.key);
    if (parentIndex < 0) {
      return;
    }
    this.drillPath.set([
      {
        key: row.key,
        displayNameSv: row.displayNameSv,
        parentIndex,
      },
    ]);
  }
}
