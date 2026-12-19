import type { getPublicQuotationDocument } from '@/lib/quotation-documents.functions';
type CloudDocument = Awaited<ReturnType<typeof getPublicQuotationDocument>>;
export type HostingerQuotationDocument = Omit<CloudDocument,'quotation'> & { quotation: CloudDocument['quotation'] & { valid_until: string | null } };
export async function hostingerPublicQuotation<T>(action: 'read' | 'respond' | 'document', data: { token: string; decision?: 'approve' | 'deny'; remark?: string | null }): Promise<T> {
 const res = await fetch('/api/public/hostinger-quotation', { method:'POST',credentials:'same-origin',headers:{ 'content-type':'application/json' },body:JSON.stringify({ action,data }) });
 const body = await res.json();
 if (!res.ok) throw new Error(body.error ?? 'Quotation is unavailable.');
 return body;
}