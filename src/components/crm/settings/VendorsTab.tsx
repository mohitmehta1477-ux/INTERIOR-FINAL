import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { UserPlus, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createVendorAccount, listVendors } from "@/lib/vendors.functions";

const empty = { fullName: "", email: "", password: "", phone: "", address: "", pincode: "" };
export function VendorsTab() {
  const qc = useQueryClient();
  const list = useServerFn(listVendors);
  const create = useServerFn(createVendorAccount);
  const [adding, setAdding] = useState(false);
  const [values, setValues] = useState(empty);
  const query = useQuery({ queryKey: ["vendors"], queryFn: () => list() });
  const mutation = useMutation({ mutationFn: () => create({ data: values }), onSuccess: () => {
    setValues(empty); setAdding(false); void qc.invalidateQueries({ queryKey: ["vendors"] }); toast.success("Vendor login created.");
  }, onError: (e: Error) => toast.error(e.message) });
  return <section>
    <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Vendors</h2><Button size="sm" onClick={() => setAdding(!adding)}><UserPlus className="size-4" />Add vendor</Button></div>
    {adding && <form className="border-border mt-5 grid gap-4 border-b pb-5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }}>
      {([ ["fullName", "Vendor name", "text"], ["email", "Login email", "email"], ["password", "Password", "password"], ["phone", "Contact number", "tel"], ["address", "Address", "text"], ["pincode", "Pincode", "text"] ] as const).map(([key, label, type]) => <div key={key} className="space-y-1.5"><Label htmlFor={`vendor-${key}`}>{label}</Label><Input id={`vendor-${key}`} type={type} required value={values[key]} minLength={key === "password" ? 6 : undefined} maxLength={key === "pincode" ? 6 : undefined} pattern={key === "pincode" ? "[0-9]{6}" : undefined} autoComplete={key === "password" ? "new-password" : "off"} onChange={(e) => setValues({ ...values, [key]: e.target.value })} /></div>)}
      <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? "Creating…" : "Create vendor login"}</Button><Button type="button" variant="ghost" onClick={() => { setAdding(false); setValues(empty); }}>Cancel</Button></div>
    </form>}
    {query.isPending && <p className="loading-state text-muted-foreground mt-5 text-sm">Loading…</p>}
    {query.error && <p className="text-destructive mt-5 text-sm">{query.error.message}</p>}
    {query.data?.length === 0 && <p className="text-muted-foreground mt-5 text-sm">No vendors onboarded yet.</p>}
    <div className="mt-5 grid gap-3 sm:grid-cols-2">{query.data?.map((v) => <article key={v.user_id} className="border-border rounded-lg border p-4"><div className="flex justify-between gap-2"><h3 className="font-semibold">{v.name}</h3><span className="text-muted-foreground text-xs">{v.is_active ? "Active" : "Inactive"}</span></div><p className="text-muted-foreground mt-2 text-sm">{v.address}</p><p className="mt-2 flex items-center gap-1 text-sm"><MapPin className="size-3.5" />{v.pincode} · {v.phone}</p></article>)}</div>
  </section>;
}