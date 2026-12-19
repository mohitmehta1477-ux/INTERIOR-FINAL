import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShareToggle } from './ShareToggle';
import { Download, Eye, EyeOff, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { db } from '@/lib/crm/db';
import { SLIP_STATUSES, inr, monthLabel, netPay, type SlipStatus, type SalarySlip } from '@/lib/crm/hrms';
import { salaryDetailsSchema, salaryTotals, type SalaryDetails } from '@/lib/crm/salary-details.mjs';
import { deliverFile } from '@/lib/crm/file-download';
import { SalarySlipDocument } from './SalarySlipDocument';
import { field, card, useEmployees, nameOf } from './shared';
import { oneOf, toNumber } from "@/lib/checked";
import { SLIP_STATUS_VALUES } from "@/lib/crm/row-shapes";
const initial = (period: string): SalaryDetails => ({ payment_method: 'cash', employee_code: '', employee_name: '', fields: [
  { label: 'Bank', value: '' }, { label: 'Bank A/c No.', value: '' }, { label: 'DOJ', value: '' }, { label: 'LOP Days', value: '' },
  { label: 'PF No.', value: '' }, { label: 'STD Days', value: String(new Date(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0).getDate()) },
  { label: 'Location', value: '' }, { label: 'Worked Days', value: '' }, { label: 'Department', value: '' }, { label: 'Management Level', value: '' },
  { label: 'Facility', value: '' }, { label: 'Entity', value: '' }, { label: 'PF – UAN', value: '' },
], earnings: ['BASIC', 'HOUSE RENT ALLOWANCE', 'SPECIAL ALLOWANCE', 'TRANSPORT ALLOWANCE', 'INCENTIVE'].map(label => ({ label, amount: 0 })), deductions: [{ label: 'PROVIDENT FUND', amount: 0 }] });
const PAYMENT_METHODS = ['cash', 'bank', 'other'] as const;

export function SalaryTab({ manage, period }: { manage: boolean; period: string }) {
  const qc = useQueryClient(), employees = useEmployees();
  const slips = useQuery({ queryKey: ['salary', period], queryFn: () => db.listSalarySlips(period) });
  const [userId, setUserId] = useState(''), [status, setStatus] = useState<SlipStatus>('draft');
  const [details, setDetails] = useState<SalaryDetails>(() => initial(period));
  const [show, setShow] = useState(true), [previewId, setPreviewId] = useState<string | null>(null), [editing, setEditing] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const employee = employees.data?.find(e => e.id === userId);
  const current = { ...details, employee_code: employee?.employee_code ?? '', employee_name: employee?.full_name || employee?.email || '' };
  const paidDays = useQuery({ queryKey: ['attendance-paid-days', userId, period], queryFn: () => db.attendancePaidDays(userId, period), enabled: manage && !!userId && !editing });
  useEffect(() => { if (!editing && paidDays.data !== undefined) setDetails(d => ({ ...d, fields: d.fields.map(f => f.label === 'Worked Days' ? { ...f, value: String(paidDays.data) } : f) })); }, [paidDays.data, editing]);
  const savedDetails = (s: SalarySlip): SalaryDetails => s.details ?? { ...initial(s.period_month), employee_code: employees.data?.find(e => e.id === s.user_id)?.employee_code ?? '', employee_name: nameOf(employees.data, s.user_id), fields: [{ label: 'Worked Days', value: String(s.days_paid) }], earnings: [{ label: 'BASIC', amount: toNumber(s.basic) }, { label: 'HOUSE RENT ALLOWANCE', amount: toNumber(s.hra) }, { label: 'ALLOWANCES', amount: toNumber(s.allowances) }], deductions: [{ label: 'DEDUCTIONS', amount: toNumber(s.deductions) }] };
  const save = useMutation({ mutationFn: async () => {
    const validated = salaryDetailsSchema.parse(current), totals = salaryTotals(validated);
    const days = Number(validated.fields.find(f => f.label === 'Worked Days')?.value || 0);
    if (!Number.isFinite(days) || days < 0 || days > 31) throw new Error('Worked days must be between 0 and 31');
    await db.saveSalarySlip({ user_id: userId, period_month: period, basic: totals.basic, hra: totals.hra, allowances: totals.allowances, deductions: totals.deductions, days_paid: days, status, notes: null, details: validated });
  }, onSuccess: () => { toast.success('Salary slip saved'); void qc.invalidateQueries({ queryKey: ['salary'] }); }, onError: (e: Error) => toast.error(e.message) });
  const remove = useMutation({ mutationFn: (id: string) => db.deleteSalarySlip(id), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['salary'] }); }, onError: (e: Error) => toast.error(e.message) });
  const download = async (s: SalarySlip) => { setDownloading(s.id); try { const { buildSalaryPdf } = await import('@/lib/crm/salary-pdf'); const data = savedDetails(s); const bytes = await buildSalaryPdf(data, s.period_month); await deliverFile(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), `Payslip-${data.employee_code || s.user_id}-${s.period_month.slice(0, 7)}.pdf`); } catch { toast.error('Could not download salary slip'); } finally { setDownloading(null); } };
  const changeRow = (key: 'earnings' | 'deductions', index: number, patch: Partial<SalaryDetails['earnings'][number]>) => setDetails(d => ({ ...d, [key]: d[key].map((r, i) => i === index ? { ...r, ...patch } : r) }));
  return <>
    {manage ? <section className={card}>
      <h2 className="text-section">Generate slip — {monthLabel(period)}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-3"><div><Label>Employee *</Label><select aria-label="Employee" className={field} value={userId} onChange={e => { setUserId(e.target.value); setEditing(false); const p = employees.data?.find(p => p.id === e.target.value); setDetails({ ...initial(period), fields: initial(period).fields.map(f => f.label === 'DOJ' ? { ...f, value: p?.joined_on || '' } : f) }); }}><option value="">Select employee</option>{(employees.data ?? []).map(e => <option key={e.id} value={e.id}>{e.employee_code ? `${e.employee_code} · ` : ''}{e.full_name || e.email}</option>)}</select></div>
        <div><Label>Employee ID</Label><Input value={current.employee_code} readOnly /></div>
        <div><Label>Payment mode</Label><select aria-label="Payment mode" className={field} value={details.payment_method} onChange={e => setDetails(d => ({ ...d, payment_method: oneOf(PAYMENT_METHODS, e.target.value, d.payment_method) }))}><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="other">Other</option></select></div>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{details.fields.map((f, i) => <div key={i}><div className="mb-1 flex items-center gap-2"><Input aria-label={`Field label ${i + 1}`} className="h-8 text-xs" maxLength={80} value={f.label} onChange={e => setDetails(d => ({ ...d, fields: d.fields.map((r, j) => j === i ? { ...r, label: e.target.value } : r) }))} /><span className="text-muted-foreground text-xs">Optional</span></div><div className="flex gap-1"><Input aria-label={f.label} maxLength={200} value={f.value} onChange={e => setDetails(d => ({ ...d, fields: d.fields.map((r, j) => j === i ? { ...r, value: e.target.value } : r) }))} /><Button variant="ghost" size="icon" title={`Remove ${f.label}`} aria-label={`Remove ${f.label}`} onClick={() => setDetails(d => ({ ...d, fields: d.fields.filter((_, j) => j !== i) }))}><X className="size-4" /></Button></div></div>)}</div>
      <Button className="mt-3" variant="outline" size="sm" disabled={details.fields.length >= 24} onClick={() => setDetails(d => ({ ...d, fields: [...d.fields, { label: `Additional field ${d.fields.length + 1}`, value: '' }] }))}><Plus className="size-4" /> Add field</Button>
      <div className="mt-6 grid gap-5 lg:grid-cols-2">{(['earnings', 'deductions'] as const).map(key => <div key={key}><h3 className="mb-3 font-semibold capitalize">{key}</h3>{details[key].map((r, i) => <div key={i} className="mb-2 grid grid-cols-[minmax(0,1fr)_100px_36px] gap-1"><Input aria-label={`${key} label ${i + 1}`} maxLength={80} value={r.label} onChange={e => changeRow(key, i, { label: e.target.value })} /><Input aria-label={`${key} amount ${i + 1}`} type="number" min="0" step="0.01" value={r.amount || ''} onChange={e => changeRow(key, i, { amount: Number(e.target.value) })} /><Button variant="ghost" size="icon" title={`Remove ${r.label}`} aria-label={`Remove ${r.label}`} onClick={() => setDetails(d => ({ ...d, [key]: d[key].filter((_, j) => j !== i) }))}><X className="size-4" /></Button></div>)}<Button variant="outline" size="sm" disabled={details[key].length >= 24} onClick={() => setDetails(d => ({ ...d, [key]: [...d[key], { label: 'Other', amount: 0 }] }))}><Plus className="size-4" /> Add {key === 'earnings' ? 'earning' : 'deduction'}</Button></div>)}</div>
      <div className="mt-5 flex flex-wrap items-end gap-3"><div><Label>Status</Label><select aria-label="Status" className={field} value={status} onChange={e => setStatus(oneOf(SLIP_STATUS_VALUES, e.target.value, status))}>{SLIP_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}</select></div><Button disabled={!userId || save.isPending} onClick={() => save.mutate()}>Save slip</Button><Button variant="outline" onClick={() => setShow(v => !v)}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}{show ? 'Hide preview' : 'Show preview'}</Button></div>
      {show && salaryDetailsSchema.safeParse(current).success ? <div className="mt-5"><SalarySlipDocument details={current} period={period} /></div> : null}
    </section> : null}
    <section className={card}><h2 className="text-section">Slips — {monthLabel(period)}</h2><div className="mt-4 space-y-3">{(slips.data ?? []).map(s => <div key={s.id} className="rounded-md border border-border p-3"><div className="flex flex-wrap items-center gap-3"><span className="mr-auto font-medium">{savedDetails(s).employee_code || '—'} · {savedDetails(s).employee_name}</span><span className="text-muted-foreground text-xs capitalize">{s.status}</span><strong>{inr(netPay(s))}</strong><Button variant="outline" size="sm" disabled={downloading === s.id} onClick={() => void download(s)}><Download className="size-4" />Download PDF</Button><Button variant="ghost" size="icon" title="Preview slip" aria-label="Preview slip" onClick={() => setPreviewId(v => v === s.id ? null : s.id)}><Eye className="size-4" /></Button>{manage ? <><ShareToggle kind="salary" id={s.id} shared={!!s.shared_with_employee} /><Button variant="ghost" size="icon" title="Edit slip" aria-label="Edit slip" onClick={() => { setEditing(true); setUserId(s.user_id); setDetails(savedDetails(s)); setStatus(s.status); setShow(true); }}><Pencil className="size-4" /></Button><Button variant="ghost" size="icon" title="Delete slip" aria-label="Delete slip" disabled={remove.isPending} onClick={() => remove.mutate(s.id)}><Trash2 className="size-4" /></Button></> : null}</div>{previewId === s.id ? <div className="mt-4"><SalarySlipDocument details={savedDetails(s)} period={s.period_month} /></div> : null}</div>)}{slips.data?.length === 0 ? <p className="text-muted-foreground text-sm">No slips for this month.</p> : null}{slips.isError ? <p className="text-destructive text-sm">Could not load salary slips. Import the payroll SQL and try again.</p> : null}</div></section>
  </>;
}
