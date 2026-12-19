import { z } from 'zod';
const amount = z.number().finite().min(0).max(1e10).refine(v => Math.abs(v * 100 - Math.round(v * 100)) < .001, 'Use up to two decimal places');
const item = z.object({ label: z.string().trim().min(1).max(80), amount }).strict();
export const salaryDetailsSchema = z.object({
  payment_method: z.enum(['cash', 'bank', 'other']).default('cash'),
  employee_code: z.string().trim().max(100).default(''),
  employee_name: z.string().trim().max(300).default(''),
  fields: z.array(z.object({ label: z.string().trim().min(1).max(80), value: z.string().trim().max(200).default('') }).strict()).max(24).default([]),
  earnings: z.array(item).max(24).default([]),
  deductions: z.array(item).max(24).default([]),
}).strict();
const sum = rows => rows.reduce((n, r) => n + Math.round(r.amount * 100), 0);

export function salaryTotals(details) {
  const d = salaryDetailsSchema.parse(details);
  const basic = sum(d.earnings.filter(r => r.label.toUpperCase() === 'BASIC'));
  const hra = sum(d.earnings.filter(r => ['HRA', 'HOUSE RENT ALLOWANCE'].includes(r.label.toUpperCase())));
  const gross = sum(d.earnings), deductions = sum(d.deductions);
  return { basic: basic / 100, hra: hra / 100, allowances: (gross - basic - hra) / 100, deductions: deductions / 100, gross: gross / 100, net: (gross - deductions) / 100 };
}
