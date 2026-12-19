export async function hostingerPublicHandover<T>(action:'read' | 'file' | 'decide',data:unknown):Promise<T> {
  const response = await fetch('/api/public/hostinger-handover',{ method:'POST',headers:{ 'content-type':'application/json' },body:JSON.stringify({ action,data }) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'Handover request could not be completed.');
  return body;
}
