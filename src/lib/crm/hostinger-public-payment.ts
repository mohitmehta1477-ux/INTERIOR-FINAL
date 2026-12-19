export async function hostingerPublicPayment<T>(action:'read' | 'submit' | 'receipt',data:unknown):Promise<T> {
 const response = await fetch('/api/public/hostinger-payment',{ method:'POST',headers:{ 'content-type':'application/json' },body:JSON.stringify({ action,data }) });
 const body = await response.json();
 if (!response.ok) throw new Error(body.error ?? 'Payment request could not be completed.');
 return body;
}