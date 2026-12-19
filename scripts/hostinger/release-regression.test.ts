import { describe, expect, it } from 'vitest';
import { actorKey, createDatabaseRateLimiter } from '../../deploy/hostinger/mysql/rate-limit.mjs';
import { hrPolicy, payrollMonth, payslipFromStructure } from '../../deploy/hostinger/mysql/hr-rules.mjs';
import { salaryTotals } from '../../src/lib/crm/salary-details.mjs';
import { returnOnSpend } from '../../src/components/crm/social/ads/ads-text';

const key = (action: string) => actorKey("manager", action);
describe('publishing, reports and payroll regression', () => {
  it('isolates polling, account operations and publish retries while retaining limits', async () => {
    const counts = new Map<string, number>();
    const limiter = createDatabaseRateLimiter({ execute: async (sql: string, [key]: [string]) => {
      if (sql.startsWith('INSERT')) counts.set(key, (counts.get(key) ?? 0) + 1);
      return [[{ attempts: counts.get(key) }]];
    } });
    for (let i=0; i<600; i++) expect(await limiter(key('social-publishing'))).toBe(true);
    expect(await limiter(key('social-publishing'))).toBe(false);
    for (let i=0; i<120; i++) expect(await limiter(key('me'))).toBe(true);
    expect(await limiter(key('me'))).toBe(false);
    expect(await limiter(key('social-studio'))).toBe(true);
    expect(key('social-studio')).not.toBe(key('social-queue-publish'));
    expect(await limiter(key('social-queue-publish'))).toBe(true);
    expect(key('social-retry-publish')).toBe(key('social-queue-publish'));
    expect(await limiter(actorKey('other','me'))).toBe(true);
  });
  it('caps line items as well as the net payable', () => {
    const pay = payslipFromStructure({ earnings:[{label:'BASIC',kind:'percent',value:100}],deductions:[{label:'One',kind:'fixed',value:750},{label:'Two',kind:'fixed',value:700}] },1000,31,31);
    expect(pay.deductionRows).toEqual([{label:'One',amount:750},{label:'Two',amount:250}]);
    expect(salaryTotals({payment_method:'bank',employee_name:'Test',employee_code:'1',fields:[],earnings:pay.earningRows,deductions:pay.deductionRows})).toMatchObject({net:0,deductions:1000});
  });
  it('does not infer paid leave from an orphaned attendance mark', () => {
    const policy=hrPolicy({});
    const calc=payrollMonth({month:'2026-12-01',policy,shift:policy.shifts[0],attendance:[{work_date:'2026-12-01',status:'leave'}],leaves:[],holidays:new Set()});
    expect(calc.paidLeave).toBe(0);
  });
  it('does not mix currencies or divide by zero', () => {
    expect(returnOnSpend(1000,100,'USD')).toBe('—');
    expect(returnOnSpend(1000,100,'INR')).toBe('10×');
    expect(returnOnSpend(1000,0,'INR')).toBe('—');
  });
});
