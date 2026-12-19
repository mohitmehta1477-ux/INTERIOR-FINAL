import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FilePicker } from "@/components/crm/FilePicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { listVisitReports, sendVisitReport } from "@/lib/visit-reports.functions";
import { decideSiteVisit, listVisitRequests, requestSiteVisit } from "@/lib/visit-requests.functions";
import { isHostingerBackend } from "@/lib/crm/backend";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { toText } from "@/lib/checked";

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.addEventListener("load", () => resolve(toText(r.result).split(",")[1] ?? ""));
    r.addEventListener("error", reject);
    r.readAsDataURL(file);
  });
}

/** Site visit reports: team adds notes + photos, customer sees them. */
export function VisitReports({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const list = useCrmFn(listVisitReports, hostingerOps.listVisitReports);
  const send = useCrmFn(sendVisitReport, hostingerOps.sendVisitReport);
  const reports = useQuery({
    queryKey: ["visit-reports", projectId],
    queryFn: () => list({ data: { projectId } }),
  });
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [reqDate, setReqDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [purpose, setPurpose] = useState("");
  const listReq = useCrmFn(listVisitRequests, hostingerOps.listVisitRequests);
  const askFn = useCrmFn(requestSiteVisit, hostingerOps.requestSiteVisit);
  const decideFn = useCrmFn(decideSiteVisit, hostingerOps.decideSiteVisit);
  const requests = useQuery({
    queryKey: ["visit-requests", projectId],
    queryFn: () => listReq({ data: { projectId } }),
    enabled: canManage,
  });
  const reqItems = requests.data?.items ?? [];
  const isHead = requests.data?.isHead ?? false;
  const refreshReq = () => qc.invalidateQueries({ queryKey: ["visit-requests", projectId] });

  async function ask() {
    if (purpose.trim().length < 3) { toast.error("Enter the purpose of the visit."); return; }
    try {
      await askFn({ data: { projectId, visitDate: reqDate, purpose } });
      toast.success("Request sent to team head for approval");
      setPurpose(""); setOpen(false); void refreshReq();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not send request"); }
  }
  async function decide(id: string, approve: boolean) {
    const note = approve ? undefined : (window.prompt("Reject reason (optional)") ?? undefined);
    try {
      await decideFn({ data: { id, approve, note } });
      toast.success(approve ? "Site visit approved" : "Site visit rejected");
      void refreshReq();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
  }

  async function submit() {
    if (notes.trim().length < 3) { toast.error("Please write visit notes"); return; }
    if (files.some((f) => f.size > 5 * 1024 * 1024)) { toast.error("Each photo must be under 5 MB"); return; }
    if (isHostingerBackend && files.reduce((n, f) => n + f.size, 0) > 10 * 1024 * 1024) { toast.error("Photos must be under 10 MB in total"); return; }
    setBusy(true);
    try {
      const photos = await Promise.all(
        files.map(async (f) => ({ name: f.name, type: f.type, dataBase64: await toBase64(f) })),
      );
      if (!reportFor) return;
      const res = await send({ data: { projectId, requestId: reportFor, visitDate: date, notes, photos } });
      toast.success(res.emailSent ? "Visit report sent to customer" : "Visit report saved");
      setNotes("");
      setFiles([]);
      setReportFor(null);
      void refreshReq();
      void qc.invalidateQueries({ queryKey: ["visit-reports", projectId] });
      void qc.invalidateQueries({ queryKey: ["project-updates", projectId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send report");
    } finally {
      setBusy(false);
    }
  }

  const rows = reports.data ?? [];
  if (!canManage && rows.length === 0) return null;

  return (
    <div className="border-border mt-4 border-t pt-4">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">Site visit reports</p>
        {canManage && !isHead && (
          <Button size="sm" variant="outline" onClick={() => setOpen((v) => !v)}>
            {open ? "Cancel" : "Request site visit"}
          </Button>
        )}
      </div>

      {open && (
        <div className="mt-3 space-y-3 rounded-lg border p-3">
          <label className="block text-sm">
            Planned visit date
            <Input type="date" value={reqDate} onChange={(e) => setReqDate(e.target.value)} className="mt-1" />
          </label>
          <label className="block text-sm">
            Purpose *
            <Textarea value={purpose} onChange={(e) => setPurpose(e.target.value)} rows={2} className="mt-1" placeholder="Why is this visit needed?" />
          </label>
          <Button size="sm" onClick={ask}>Send to team head</Button>
        </div>
      )}

      {canManage && reqItems.filter((r) => !r.used_at).length > 0 && (
        <ul className="mt-3 space-y-2">
          {reqItems.filter((r) => !r.used_at).map((r) => (
            <li key={r.id} className="rounded-md border p-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{r.visit_date}</strong> · {r.requester} — {r.purpose}
                </span>
                <span className="text-xs font-medium capitalize">
                  {r.status === "pending"
                    ? "Pending with head"
                    : `${r.status} by ${r.decider ?? "head"}`}
                </span>
              </div>
              {r.decision_note && <p className="text-muted-foreground mt-1 text-xs">Note: {r.decision_note}</p>}
              <div className="mt-2 flex gap-2">
                {r.status === "pending" && isHead && (
                  <>
                    <Button size="sm" onClick={() => decide(r.id, true)}>Approve</Button>
                    <Button size="sm" variant="outline" onClick={() => decide(r.id, false)}>Reject</Button>
                  </>
                )}
                {r.status === "approved" && !isHead && (
                  <Button size="sm" variant="outline" onClick={() => { setReportFor(r.id); setDate(r.visit_date); }}>
                    Add visit report
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {reportFor && (
        <div className="mt-3 space-y-3 rounded-lg border p-3">
          <label className="block text-sm">
            Visit date
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1" />
          </label>
          <label className="block text-sm">
            Notes *
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What was checked, progress, issues, next steps…"
              className="mt-1"
              rows={4}
            />
          </label>
          <FilePicker
            label="Photos"
            hint={isHostingerBackend ? "Up to 6 photos, PNG/JPG/WEBP, 10 MB in total" : "Up to 6 photos, PNG/JPG, under 5 MB each"}
            accept="image/png,image/jpeg,image/webp"
            multiple
            files={files}
            onFiles={(f) => setFiles(f.slice(0, 6))}
          />
          <Button size="sm" onClick={submit} disabled={busy}>
            {busy ? "Sending…" : "Save & email customer"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setReportFor(null)}>Cancel</Button>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="text-muted-foreground mt-2 text-sm">No visit reports yet.</p>
      ) : (
        <ul className="mt-3 space-y-4">
          {rows.map((r) => (
            <li key={r.id} className="text-sm">
              <p className="font-medium">{r.title}</p>
              <p className="text-muted-foreground mt-0.5 whitespace-pre-line">{r.notes}</p>
              {r.photos.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {r.photos.map((u) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer">
                      <img src={u} alt="Site visit" className="h-24 w-24 rounded-md border object-cover" />
                    </a>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
