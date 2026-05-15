import type { DashboardCategoryStackedChart } from './dashboard-store.service';

export type DashboardCategoryRow = {
  key: string;
  displayNameSv: string;
  value: number;
  hasChildren: boolean;
};

export type DashboardCategoryDrillCrumb = {
  key: string;
  displayNameSv: string;
  parentIndex: number;
};

export function categoryChartPeriodTotal(
  stack: DashboardCategoryStackedChart,
): number {
  return stack.parents.reduce((sum, p) => sum + p.value, 0);
}

export function categoryRowsAtRoot(
  stack: DashboardCategoryStackedChart,
): DashboardCategoryRow[] {
  return stack.parents
    .map((parent, parentIndex) => ({
      key: parent.key,
      displayNameSv: parent.displayNameSv,
      value: parent.value,
      hasChildren: categoryChildRows(stack, parentIndex).length > 0,
    }))
    .sort((a, b) => b.value - a.value);
}

export function categoryChildRows(
  stack: DashboardCategoryStackedChart,
  parentIndex: number,
): DashboardCategoryRow[] {
  return stack.series
    .map((series) => ({
      key: series.key,
      displayNameSv: series.displayNameSv,
      value: series.data[parentIndex] ?? 0,
      hasChildren: false,
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value);
}

export function categoryRowsForPath(
  stack: DashboardCategoryStackedChart,
  path: readonly DashboardCategoryDrillCrumb[],
): DashboardCategoryRow[] {
  if (path.length === 0) {
    return categoryRowsAtRoot(stack);
  }
  const last = path[path.length - 1];
  return categoryChildRows(stack, last.parentIndex);
}
