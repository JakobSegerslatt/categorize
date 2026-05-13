const sekFormatter = new Intl.NumberFormat('sv-SE', {
  style: 'currency',
  currency: 'SEK',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

/**
 * Formats an amount as Swedish kronor for UI display (whole kronor only, no öre).
 * MVP uses SEK only; use this for tables, charts, tooltips, and receipt line amounts.
 */
export function formatSek(amount: number): string {
  return sekFormatter.format(amount);
}
