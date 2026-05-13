export type DashboardQuery = {
  interval: 'monthly' | 'yearly';
  mode: 'amount' | 'percentage';
  view: 'receipt' | 'category' | 'trend';
  year: number;
  month?: number;
};
