import { LOGO_URL } from '@/lib/brand';
import { monthLabel } from '@/lib/crm/hrms';
import { salaryTotals, type SalaryDetails } from '@/lib/crm/salary-details.mjs';
const inr = (n: number) => n.toLocaleString('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function SalarySlipDocument({ details, period }: { details: SalaryDetails; period: string }) {
  const totals = salaryTotals(details);
  const rowCount = Math.max(details.earnings.length, details.deductions.length);
  const fields = [{ label: 'Employee ID', value: details.employee_code || '—' }, { label: 'Name', value: details.employee_name || '—' }, { label: 'Payment mode', value: details.payment_method.toUpperCase() }, ...details.fields.filter(f => f.value.trim())];
  return <article className="salary-paper">
    <header className="salary-header"><img src={LOGO_URL} alt="Interior Home Expert" /><div><strong>INTERIOR HOME EXPERT</strong><h3>Payslip for {monthLabel(period)}</h3></div></header>
    <dl className="salary-info">{fields.map((f, i) => <div key={i}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
    <div className="salary-columns">{([{ title: 'Earnings', rows: details.earnings, total: totals.gross, label: 'Gross earnings' }, { title: 'Deductions', rows: details.deductions, total: totals.deductions, label: 'Gross deductions' }]).map(group => <table key={group.title}><thead><tr><th>{group.title}</th><th>Amount in Rs.</th></tr></thead><tbody>{Array.from({ length: rowCount }, (_, i) => { const r = group.rows[i]; return <tr key={i}><td>{r?.label || '\u00a0'}</td><td>{r ? inr(r.amount) : '\u00a0'}</td></tr>; })}</tbody><tfoot><tr><th>{group.label}</th><th>{inr(group.total)}</th></tr></tfoot></table>)}</div>
    <div className="salary-net"><strong>NET PAY</strong><strong>{inr(totals.net)}</strong></div>
  </article>;
}
