import type { z } from 'zod';
export interface SalaryDetails {
  payment_method: 'cash' | 'bank' | 'other'; employee_code: string; employee_name: string;
  fields: { label: string; value: string }[];
  earnings: { label: string; amount: number }[]; deductions: { label: string; amount: number }[];
}
export const salaryDetailsSchema: z.ZodType<SalaryDetails>;
export function salaryTotals(details: SalaryDetails): { basic: number; hra: number; allowances: number; deductions: number; gross: number; net: number };
