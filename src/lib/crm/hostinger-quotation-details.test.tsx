import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { HostingerQuotationDesk } from '@/components/crm/HostingerQuotationDesk';

vi.mock('@/components/crm/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => children, useCurrentUser: () => ({ data: { roles: ['super_admin'] } }) }));
vi.mock('@/components/crm/QuotationDialog', () => ({ QuotationDialog: () => null }));
vi.mock('@/lib/crm/db', () => ({ db: { listLeads: async () => [] } }));
vi.mock('@/lib/crm/adapter.hostinger', () => ({
  listHostingerQuotations: async () => [{ id: 'saved', customer_name: 'Design test', quote_number: 'QT-SAVED', version: 1, total_amount: 11800, advance_amount: 5900, gst_enabled: true, status: 'draft', items: [{ name: '2D', amount: 5000 }, { name: '3D', amount: 5000 }], payment_schedule: [{ stage: 'Start design', amount: 5900 }, { stage: 'Finish design', amount: 5900 }] }],
  saveHostingerQuotation: vi.fn(), requestHostingerQuotationReview: vi.fn(), decideHostingerQuotationReview: vi.fn(), sendHostingerQuotation: vi.fn(), createHostingerPaymentLink: vi.fn(),
}));

it('reads both stored payment milestone amounts in the saved quotation details', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    await act(async () => {
      root.render(<QueryClientProvider client={client}><HostingerQuotationDesk /></QueryClientProvider>);
      await new Promise(resolve => setTimeout(resolve, 30));
    });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    const details = [...document.querySelectorAll('button')].find(button => button.textContent === 'View details');
    if (!details) throw new Error('Saved quotation not available');
    await act(async () => details.click());
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) throw new Error('Saved detail did not open');
    const amounts = [...dialog.querySelectorAll('section span')].map(span => span.textContent).filter(text => text?.startsWith('₹'));
    expect(amounts).toEqual(['₹5,900', '₹5,900']);
  } finally {
    await act(async () => root.unmount());
    client.clear();
    container.remove();
  }
});