import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { useState } from "react";
import { toast } from "sonner";
import { QuotationPreview } from "@/components/crm/QuotationPreview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getQuotationSettings, saveQuotationSettings } from "@/lib/company-settings.functions";
import { field } from "./shared";

export function CompanyTab() {
  const qc = useQueryClient();
  const load = useCrmFn(getQuotationSettings, hostingerOps.getQuotationSettings);
  const save = useCrmFn(saveQuotationSettings, hostingerOps.saveQuotationSettings);

  const settings = useQuery({ queryKey: ["quotation-settings"], queryFn: () => load({}) });
  const [form, setForm] = useState<{
    companyName: string;
    gstin: string;
    address: string;
    phone: string;
    website: string;
    accountName: string;
    bankName: string;
    accountNumber: string;
    ifsc: string;
    ratePerSqft: string;
    terms: string;
  } | null>(null);

  const data = settings.data;
  const value =
    form ??
    (data
      ? {
          companyName: data.billing.company_name ?? "",
          gstin: data.billing.gstin ?? "",
          address: data.billing.address ?? "",
          phone: data.billing.phone ?? "",
          website: data.billing.website ?? "",
          accountName: data.billing.account_name ?? "",
          bankName: data.billing.bank_name ?? "",
          accountNumber: data.billing.account_number ?? "",
          ifsc: data.billing.ifsc ?? "",
          ratePerSqft: String(data.ratePerSqft ?? ""),
          terms: (data.terms ?? []).join("\n"),
        }
      : null);

  const set = (key: string, v: string) =>
    setForm((prev) => ({ ...(prev ?? value!), [key]: v }));

  const saveMutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          companyName: value!.companyName.trim() || null,
          gstin: value!.gstin.trim() || null,
          address: value!.address.trim() || null,
          phone: value!.phone.trim() || null,
          website: value!.website.trim() || null,
          accountName: value!.accountName.trim() || null,
          bankName: value!.bankName.trim() || null,
          accountNumber: value!.accountNumber.trim() || null,
          ifsc: value!.ifsc.trim() || null,
          ratePerSqft: Number(value!.ratePerSqft) || 1,
          terms: value!.terms
            .split("\n")
            .map((t) => t.trim())
            .filter(Boolean),
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["quotation-settings"] });
      setForm(null);
      toast.success("Company details saved.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!value) {
    return <p className="loading-state text-muted-foreground text-sm">Loading company details…</p>;
  }

  const text = (
    id: string,
    label: string,
    key: keyof typeof value,
    placeholder = "",
  ) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        className={field}
        placeholder={placeholder}
        value={value[key]}
        onChange={(e) => set(key, e.target.value)}
      />
    </div>
  );

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section className="panel min-w-0 space-y-6 p-6">

        <div>
          <p className="eyebrow">Shown on quotations &amp; receipts</p>
          <h2 className="mt-1 text-section">Your company details</h2>
          <p className="text-muted-foreground mt-2 text-sm">
            Add your company, bank and GST details here. They appear automatically on every customer quotation and PDF.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {text("company-name", "Company name", "companyName", "Interior Home Expert")}
          {text("company-gstin", "GSTIN", "gstin", "22AAAAA0000A1Z5")}
          {text("company-phone", "Phone", "phone", "+91 98765 43210")}
          {text("company-website", "Website", "website", "www.example.com")}
        </div>

        <div className="space-y-2">
          <Label htmlFor="company-address">Address</Label>
          <Textarea
            id="company-address"
            rows={2}
            value={value.address}
            onChange={(e) => set("address", e.target.value)}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {text("bank-account-name", "Account name", "accountName")}
          {text("bank-name", "Bank", "bankName")}
          {text("bank-account-number", "Account number", "accountNumber")}
          {text("bank-ifsc", "IFSC", "ifsc")}
          {text("rate-sqft", "Rate per sq.ft. (₹)", "ratePerSqft", "1650")}
        </div>

        <div className="space-y-2">
          <Label htmlFor="company-terms">Terms &amp; conditions (one per line)</Label>
          <Textarea
            id="company-terms"
            rows={10}
            value={value.terms}
            onChange={(e) => set("terms", e.target.value)}
          />
        </div>

        <Button disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
          {saveMutation.isPending ? "Saving…" : "Save company details"}
        </Button>
      </section>

      <aside className="panel h-fit min-w-0 overflow-hidden p-4 lg:sticky lg:top-6">
        <QuotationPreview value={value} />
      </aside>
    </div>
  );
}
