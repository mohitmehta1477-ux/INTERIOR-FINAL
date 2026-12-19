import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { QuotationDialog } from '@/components/crm/QuotationDialog';

vi.mock('@tanstack/react-start', () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock('@/lib/crm/backend', () => ({ isHostingerBackend: true }));
vi.mock('@/lib/crm/adapter.hostinger', () => ({ hostingerQuotationSettings: async () => ({ ratePerSqft: 100, serviceDeliverables: {} }) }));
vi.mock('@/lib/crm/db', () => ({ db: { listServices: async () => [] } }));
vi.mock('@/lib/discounts.functions', () => ({ getDiscountAllowance: vi.fn(), requestDiscountApproval: vi.fn() }));
vi.mock('@/lib/company-settings.functions', () => ({ getQuotationSettings: vi.fn() }));

const checkbox = (name: string) => {
  const element = document.querySelector<HTMLInputElement>(`input[type="checkbox"][aria-label="${name}"]`);
  if (!element) throw new Error(`Missing ${name} checkbox`);
  return element;
};

const changeInput = async (label: string, value: string) => {
  const input = document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
  if (!input) throw new Error(`Missing ${label}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

it('reallocates checked design rows and submits one fee with the same displayed breakdown', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const submit = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    await act(async () => {
      root.render(<QueryClientProvider client={client}><QuotationDialog open onOpenChange={() => {}} lead={{ id: 'test-lead', name: 'Test design', phone: null, email: null, project_type: 'interior', city: null, requirement: 'Interior Designing Only', area_sqft: 100 }} defaultRate={100} revise={null} saving={false} onSubmit={submit} /></QueryClientProvider>);
    });
    expect(checkbox('2D').parentElement).toHaveTextContent('₹5,000');
    expect(checkbox('3D').parentElement).toHaveTextContent('₹5,000');
    const parts = document.querySelector<HTMLInputElement>('#quote-parts');
    if (!parts) throw new Error('Interior design payment-parts control is missing');
    await act(async () => {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      if (!descriptor?.set) throw new Error('Missing native value setter');
      descriptor.set.call(parts, '2');
      parts.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(document.querySelector<HTMLInputElement>('[aria-label="Milestone 1 label"]')?.value).toBe('Advance to start work');
    expect(document.querySelector<HTMLInputElement>('[aria-label="Milestone 2 label"]')?.value).toBe('After completion of 3D');
    expect(document.querySelector('[aria-label="Milestone 3 label"]')).toBeNull();
    await act(async () => checkbox('3D').click());
    expect(checkbox('2D').parentElement).toHaveTextContent('₹10,000');
    await act(async () => checkbox('3D').click());
    await act(async () => checkbox('Front Elevation').click());
    expect(checkbox('Front Elevation').parentElement).toHaveTextContent('₹3,333');
    await act(async () => checkbox('Front Elevation').click());
    const save = [...document.querySelectorAll('button')].find(button => button.textContent === 'Save draft');
    if (!save) throw new Error('Missing save action');
    await changeInput('Milestone 1 label', '2D payment');
    await changeInput('Milestone 2 label', '3D payment');
    await changeInput('Milestone 1 amount', '3000');
    // Save stays clickable and says what is wrong instead of going grey.
    expect(save.disabled).toBe(false);
    await act(async () => save.click());
    expect(submit).not.toHaveBeenCalled();
    expect(document.querySelector('[aria-label="Needed before saving"]')).toHaveTextContent('Payment milestone amounts must add up to the quotation total.');
    await changeInput('Milestone 2 amount', '8800');
    expect(document.querySelector('[aria-label="Needed before saving"]')).toBeNull();
    await act(async () => save.click());
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ items: [expect.objectContaining({ name: '2D', amount: 5000 }), expect.objectContaining({ name: '3D', amount: 5000 })], purpose: 'Interior Designing Only', areaSqft: 100, ratePerSqft: 100 }));
    const values = submit.mock.calls[0]?.[0];
    expect(values?.partsCount).toBe(2);
    expect(values?.paymentSchedule).toEqual([{ stage: '2D payment', amount: 3000 }, { stage: '3D payment', amount: 8800 }]);
    expect(values?.paymentSchedule.reduce((total: number, stage: { amount: number }) => total + stage.amount, 0)).toBe(11800);
  } finally {
    await act(async () => root.unmount());
    client.clear();
    container.remove();
  }
});

it('preserves saved two-part amounts and custom milestone labels when reopening an interior revision', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const submit = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    await act(async () => root.render(<QueryClientProvider client={client}><QuotationDialog open onOpenChange={() => {}} lead={{ id: 'revision-lead', name: 'Revision test', phone: null, email: null, project_type: 'interior', city: null, requirement: 'Interior Designing Only', area_sqft: 200 }} revise={{ id: 'revision', version: 1, quote_number: 'TEST', items: [{ service_id: null, name: '2D', amount: 5000, kind: 'manual' }, { service_id: null, name: '3D', amount: 5000, kind: 'manual' }], apons: 0, mrp: 10000, gst_enabled: true, advance_amount: 3000, rate_per_sqft: 100, area_sqft: 100, parts_count: 2, payment_schedule: [{ stage: 'Start design', amount: 3000 }, { stage: 'Deliver design', amount: 8800 }] }} saving={false} onSubmit={submit} /></QueryClientProvider>));
    expect(document.querySelector<HTMLInputElement>('#quote-parts')?.value).toBe('2');
    expect(document.querySelector<HTMLInputElement>('#quote-area')?.value).toBe('100');
    expect(document.querySelector<HTMLInputElement>('[aria-label="Milestone 1 label"]')?.value).toBe('Start design');
    expect(document.querySelector<HTMLInputElement>('[aria-label="Milestone 1 amount"]')?.value).toBe('3000');
    expect(document.querySelector<HTMLInputElement>('[aria-label="Milestone 2 amount"]')?.value).toBe('8800');
    const reason = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('#quote-revision-note');
    const saveRevision = [...document.querySelectorAll('button')].find(button => button.textContent === 'Save revision');
    if (!saveRevision) throw new Error('Missing save revision action');
    // Without the "what changed" note, Save names the missing detail and moves to it.
    expect(saveRevision.disabled).toBe(false);
    await act(async () => saveRevision.click());
    expect(submit).not.toHaveBeenCalled();
    expect(document.querySelector('[aria-label="Needed before saving"]')).toHaveTextContent('Write what changed in this revision.');
    expect(document.activeElement).toBe(reason);
    if (reason) {
      await act(async () => {
        const proto = reason instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(reason, 'Design revision');
        reason.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    // The saved labels and amounts remain available before any extra interaction.
    expect(document.querySelector<HTMLInputElement>('[aria-label="Milestone 2 label"]')?.value).toBe('Deliver design');
    await act(async () => saveRevision.click());
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ partsCount: 2, revisionNote: 'Design revision', paymentSchedule: [{ stage: 'Start design', amount: 3000 }, { stage: 'Deliver design', amount: 8800 }] }));
    const service = document.querySelector<HTMLSelectElement>('#quote-service');
    if (!service) throw new Error('Missing service selector');
    await act(async () => { service.value = 'Construction Drawings'; service.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => { service.value = 'Interior Designing Only'; service.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(document.querySelector<HTMLInputElement>('#quote-parts')?.value).toBe('4');
    expect(document.querySelector<HTMLInputElement>('[aria-label="Milestone 1 label"]')?.value).toBe('Advance to start work');
    expect(document.querySelector<HTMLInputElement>('[aria-label="Milestone 4 label"]')?.value).toBe('Final — after delivery of complete 3Ds');
  } finally {
    await act(async () => root.unmount());
    client.clear();
    container.remove();
  }
});