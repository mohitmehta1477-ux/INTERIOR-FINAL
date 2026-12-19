import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LOGO_URL } from '@/lib/brand';
import { isHostingerBackend } from '@/lib/crm/backend';
import { claimHostingerCustomerInvite } from '@/lib/crm/adapter.hostinger';

export const Route = createFileRoute('/customer-setup/$token')({
  head:() => ({ meta:[{ title:'Set up your project account — Interior Home Expert' },{ name:'description',content:'Securely set your password for your Interior Home Expert project account.' },{ property:'og:title',content:'Set up your project account — Interior Home Expert' },{ property:'og:description',content:'Securely set your password for your Interior Home Expert project account.' },{ property:'og:type',content:'website' },{ name:'twitter:card',content:'summary' },{ name:'robots',content:'noindex' },{ name:'referrer',content:'no-referrer' }] }),
  component:CustomerSetup,
});
function CustomerSetup() {
  const { token } = Route.useParams();
  const [password,setPassword] = useState(''), [confirm,setConfirm] = useState(''), [busy,setBusy] = useState(false), [done,setDone] = useState(false), [error,setError] = useState('');
  async function submit(e:React.FormEvent) {
    e.preventDefault(); setError('');
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try { await claimHostingerCustomerInvite(token,password); setPassword(''); setConfirm(''); setDone(true); } catch(e) { setError(e instanceof Error ? e.message:'Account setup failed.'); } finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-md px-6 py-12"><img src={LOGO_URL} alt="Interior Home Expert" className="mb-10 h-12 max-w-[220px] object-contain"/><h1 className="mb-6 text-2xl font-semibold">Set up your project account</h1>{!isHostingerBackend ? <p className="text-muted-foreground">This account setup link is only available on the Hostinger CRM.</p> : done ? <div className="space-y-4"><p>Your password is set. You can now sign in to view your projects.</p><Button asChild><Link to="/">Sign in</Link></Button></div> : <form className="space-y-5" onSubmit={submit}><div className="space-y-2"><Label htmlFor="customer-password">Password</Label><Input id="customer-password" type="password" autoComplete="new-password" minLength={6} maxLength={1024} required value={password} onChange={(e) => setPassword(e.target.value)}/></div><div className="space-y-2"><Label htmlFor="customer-confirm">Confirm password</Label><Input id="customer-confirm" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)}/></div>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<Button type="submit" disabled={busy}>{busy ? 'Setting password…':'Set password'}</Button></form>}</main>;
}