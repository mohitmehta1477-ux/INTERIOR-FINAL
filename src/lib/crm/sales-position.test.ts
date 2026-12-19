import { describe, expect, it } from 'vitest';
import { salesPosition, validSalesParent } from './sales-position.mjs';

describe('Sales reporting positions', () => {
  it('identifies the saved Sales Manager position independently of executive access', () => {
    expect(salesPosition({ title: 'Sales Manager', default_role: 'sales_executive' })).toBe('manager');
  });
  it('places executives only under a manager', () => {
    expect(validSalesParent('executive', 'manager')).toBe(true);
    expect(validSalesParent('executive', 'head')).toBe(false);
    expect(validSalesParent('executive', 'executive')).toBe(false);
  });
  it('places managers only under the head', () => {
    expect(validSalesParent('manager', 'head')).toBe(true);
    expect(validSalesParent('manager', 'manager')).toBe(false);
  });
  it('keeps the head above managers and executives', () => {
    expect(validSalesParent('head', null)).toBe(true);
    expect(validSalesParent('head', 'manager')).toBe(false);
  });
});