export async function hostingerPublicDateRequest<T>(action:'read' | 'decide', data:unknown):Promise<T> {
  const response = await fetch('/api/public/hostinger-date-request', { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify({ action, data }) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'Request could not be completed.');
  return body;
}
