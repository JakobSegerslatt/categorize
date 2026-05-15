import type { DashboardCategoryStackedChart } from './dashboard-store.service';
import {
  categoryChartPeriodTotal,
  categoryChildRows,
  categoryRowsAtRoot,
  categoryRowsForPath,
} from './dashboard-category-chart.util';

const sampleStack: DashboardCategoryStackedChart = {
  shape: 'stacked',
  parents: [
    { key: 'food', displayNameSv: 'Mat', value: 60 },
    { key: 'transport', displayNameSv: 'Transport', value: 40 },
  ],
  series: [
    { key: 'dairy', displayNameSv: 'Mejeri', data: [30, 0] },
    { key: 'snacks', displayNameSv: 'Snacks', data: [30, 0] },
    { key: 'fuel', displayNameSv: 'Bränsle', data: [0, 40] },
  ],
};

describe('dashboard-category-chart.util', () => {
  it('sums parent values for period total', () => {
    expect(categoryChartPeriodTotal(sampleStack)).toBe(100);
  });

  it('lists root parents with hasChildren when subs exist', () => {
    const rows = categoryRowsAtRoot(sampleStack);
    expect(rows.map((r) => r.key)).toEqual(['food', 'transport']);
    expect(rows[0].hasChildren).toBe(true);
    expect(rows[1].hasChildren).toBe(true);
  });

  it('lists child rows for a parent index', () => {
    const children = categoryChildRows(sampleStack, 0);
    expect(children.map((r) => r.key)).toEqual(['dairy', 'snacks']);
    expect(children.every((r) => !r.hasChildren)).toBe(true);
  });

  it('resolves rows from drill path', () => {
    const drilled = categoryRowsForPath(sampleStack, [
      { key: 'food', displayNameSv: 'Mat', parentIndex: 0 },
    ]);
    expect(drilled.map((r) => r.key)).toEqual(['dairy', 'snacks']);
  });
});
