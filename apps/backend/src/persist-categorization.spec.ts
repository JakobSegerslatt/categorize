import {
  allowedReceiptTotalDifference,
  totalsWithinTolerance,
  TotalMismatchError,
} from './persist-categorization';

describe('persist-categorization tolerances', () => {
  it('allows small absolute drift', () => {
    expect(totalsWithinTolerance(102, 100)).toBe(true);
    expect(allowedReceiptTotalDifference(100)).toBeGreaterThanOrEqual(5);
  });

  it('respects relative tolerance on large totals', () => {
    expect(totalsWithinTolerance(1000, 1050)).toBe(true); // diff 50, rel allows 52.5
    expect(totalsWithinTolerance(1000, 1060)).toBe(false); // diff 60
  });

  it('labels TotalMismatchError', () => {
    const error = new TotalMismatchError('test');
    expect(error.name).toBe('TotalMismatchError');
    expect(error).toBeInstanceOf(Error);
  });
});
