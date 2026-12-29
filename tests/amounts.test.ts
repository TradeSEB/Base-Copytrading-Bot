import { describe, expect, it } from 'vitest';
import { clampBigint, minOutAfterSlippage, percentOf } from '../src/utils/amounts.js';

describe('amounts', () => {
  it('applies slippage in basis points', () => {
    expect(minOutAfterSlippage(10_000n, 150)).toBe(9_850n);
  });

  it('computes a percentage of a bigint amount', () => {
    expect(percentOf(1_000n, 10)).toBe(100n);
  });

  it('clamps values into range', () => {
    expect(clampBigint(5n, 10n, 20n)).toBe(10n);
    expect(clampBigint(25n, 10n, 20n)).toBe(20n);
    expect(clampBigint(15n, 10n, 20n)).toBe(15n);
  });
});
