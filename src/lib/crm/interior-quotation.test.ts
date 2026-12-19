import { describe, expect, it } from 'vitest';
import { splitInteriorDesignFee } from './interior-quotation';
import { computeQuotationTotals } from './types';

describe('interior design fee allocation', () => {
  it('splits the top fee equally between checked 2D and 3D items', () => {
    expect(splitInteriorDesignFee(10000, ['2D', '3D'], null).map(i => i.amount)).toEqual([5000, 5000]);
  });
  it('moves the full fee to the remaining checked item', () => {
    expect(splitInteriorDesignFee(10000, ['3D'], null).map(i => i.amount)).toEqual([10000]);
  });
  it('redistributes the same fee when another deliverable is checked', () => {
    expect(splitInteriorDesignFee(12000, ['2D', '3D', 'Front Elevation'], null).map(i => i.amount)).toEqual([4000, 4000, 4000]);
  });
  it('counts the design fee once and applies GST only once', () => {
    const items = splitInteriorDesignFee(10000, ['2D', '3D'], null);
    expect(computeQuotationTotals({ items, apons: 0, discountPercent: 0, gstEnabled: true })).toMatchObject({ lines: 10000, gst: 1800, total: 11800 });
  });
  it('preserves the fee exactly when it cannot divide into equal cents', () => {
    const amounts = splitInteriorDesignFee(10000, ['2D', '3D', 'Front Elevation'], null).map(i => i.amount);
    expect(amounts).toEqual([3333.34, 3333.33, 3333.33]);
    expect(amounts.reduce((sum, n) => sum + Math.round(n * 100), 0)).toBe(1000000);
  });
  it('keeps checked items editable on revision and retains service attribution', () => {
    expect(splitInteriorDesignFee(10000, ['2D', '3D'], 'design-service').map(i => [i.kind, i.service_id])).toEqual([['manual', 'design-service'], ['manual', 'design-service']]);
  });
  it('does not create charged items when nothing is checked', () => {
    expect(splitInteriorDesignFee(10000, [], null)).toEqual([]);
  });
});