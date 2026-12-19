import { describe, expect, it } from 'vitest';
import { salaryDetailsSchema, salaryTotals } from './salary-details.mjs';
describe('Optional employee payslip', () => {
  it('accepts cash without a bank account or any extra fields', () => {
    const parsed = salaryDetailsSchema.parse({ payment_method: 'cash' });
    expect(parsed.payment_method).toBe('cash'); expect(parsed.fields).toEqual([]);
  });
  it('accepts bank payment without requiring an account number', () => {
    expect(salaryDetailsSchema.parse({ payment_method: 'bank' }).fields).toEqual([]);
  });
  it('retains employee ID independently of removable extra fields', () => {
    const d = salaryDetailsSchema.parse({ employee_code: 'IHE-104', employee_name: 'Arup', fields: [] });
    expect(d.employee_code).toBe('IHE-104'); expect(d.employee_name).toBe('Arup');
  });
  it('matches the supplied payslip totals', () => {
    const d = salaryDetailsSchema.parse({ earnings: [{ label: 'BASIC', amount: 26560 }, { label: 'HOUSE RENT ALLOWANCE', amount: 17264 }, { label: 'SPECIAL ALLOWANCE', amount: 2496 }, { label: 'TRANSPORT ALLOWANCE', amount: 5000 }, { label: 'INCENTIVE', amount: 14342 }], deductions: [{ label: 'PROVIDENT FUND', amount: 1800 }] });
    expect(salaryTotals(d)).toEqual({ basic: 26560, hra: 17264, allowances: 21838, deductions: 1800, gross: 65662, net: 63862 });
  });
  it('removing an earning or deduction recalculates totals in cents', () => {
    const d = salaryDetailsSchema.parse({ earnings: [{ label: 'Basic', amount: .1 }, { label: 'Other', amount: .2 }], deductions: [{ label: 'PF', amount: .1 }] });
    expect(salaryTotals(d).net).toBe(.2);
    expect(salaryTotals({ ...d, deductions: [] }).net).toBe(.3);
    expect(salaryTotals({ ...d, earnings: d.earnings.slice(0, 1), deductions: [] }).net).toBe(.1);
  });
  it('rejects invalid and negative salary amounts', () => {
    expect(salaryDetailsSchema.safeParse({ earnings: [{ label: 'Basic', amount: -1 }] }).success).toBe(false);
    expect(salaryDetailsSchema.safeParse({ earnings: [{ label: 'Basic', amount: 1.234 }] }).success).toBe(false);
  });
});
