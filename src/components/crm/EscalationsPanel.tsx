import { useState } from "react";
import { downloadHostingerIssueFile, hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Paperclip,
  Printer,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  addEscalationFiles,
  confirmEscalation,
  listEscalationEvents,
  listEscalations,
  raiseEscalation,
  resolveEscalation,
} from "@/lib/escalations.functions";
import { textOrNull, toText } from "@/lib/checked";

export const STATUS_LABEL: Record<string, string> = {
  open: "Open — needs attention",
  resolved: "Resolved — waiting for customer OK",
  closed: "Closed by customer",
};

const ACTION_LABEL: Record<string, string> = {
  raised: "Issue raised",
  attachment_added: "File attached",
  resolved: "Marked resolved",
  closed_by_customer: "Customer confirmed OK",
  reopened_by_customer: "Customer reopened",
};

const MAX_FILES = 5;
const MAX_FILE_BYTES = 8_000_000;

/** Red dot / amber dot / green tick for an escalation status. */
export function EscalationDot({ status }: { status: string }) {
  const tone =
    status === "closed"
      ? "bg-primary"
      : status === "resolved"
        ? "bg-chart-5"
        : "bg-destructive";
  return <span className={`inline-block size-2 rounded-full ${tone}`} aria-hidden />;
}

type PickedFile = { base64: string; contentType: string; fileName?: string };

function readFileAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(toText(reader.result)));
    reader.addEventListener("error", () => reject(new Error("Could not read that file.")));
    reader.readAsDataURL(file);
  });
}

async function toPickedFiles(list: FileList | null): Promise<PickedFile[]> {
  const files = Array.from(list ?? []).slice(0, MAX_FILES);
  const out: PickedFile[] = [];
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) {
      toast.error(`${file.name} is larger than 8 MB.`);
      continue;
    }
    out.push({
      base64: await readFileAsBase64(file),
      contentType: file.type || "application/octet-stream",
      fileName: file.name,
    });
  }
  return out;
}

/** Hostinger sends a private file id instead of a signed link; it is fetched through the session. */
function hostingerFileId(attachment: object): string | null {
  return textOrNull(Reflect.get(attachment, "fileId"));
}

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? "" : toText(value);
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Escalations for one project. Customers raise and confirm; the team resolves.
 * An issue is only really done once the customer presses "Yes, it's OK".
 */
export function EscalationsPanel({
  projectId,
  mode,
}: {
  projectId: string;
  mode: "customer" | "team";
}) {
  const qc = useQueryClient();
  const list = useCrmFn(listEscalations, hostingerOps.listEscalations);
  const raise = useCrmFn(raiseEscalation, hostingerOps.raiseEscalation);
  const resolve = useCrmFn(resolveEscalation, hostingerOps.resolveEscalation);
  const confirm = useCrmFn(confirmEscalation, hostingerOps.confirmEscalation);
  const addFiles = useCrmFn(addEscalationFiles, hostingerOps.addEscalationFiles);
  const listEvents = useCrmFn(listEscalationEvents, hostingerOps.listEscalationEvents);

  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [newFiles, setNewFiles] = useState<PickedFile[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [showTimeline, setShowTimeline] = useState(true);

  const query = useQuery({
    queryKey: ["escalations", projectId],
    queryFn: () => list({ data: { projectId } }),
  });
  const items = query.data ?? [];

  const eventsQuery = useQuery({
    queryKey: ["escalation-events", projectId],
    queryFn: () => listEvents({ data: { projectId } }),
  });
  const events = eventsQuery.data ?? [];

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["escalations"] });
    void qc.invalidateQueries({ queryKey: ["escalation-events", projectId] });
    void qc.invalidateQueries({ queryKey: ["project-updates", projectId] });
  };

  const raiseMutation = useMutation({
    mutationFn: () =>
      raise({
        data: {
          projectId,
          title: title.trim(),
          details: details.trim() || null,
          files: newFiles.length ? newFiles : undefined,
        },
      }),
    onSuccess: () => {
      setTitle("");
      setDetails("");
      setNewFiles([]);
      toast.success("Issue escalated — your project team has been alerted.");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const attachMutation = useMutation({
    mutationFn: (vars: { id: string; files: PickedFile[] }) =>
      addFiles({ data: { escalationId: vars.id, files: vars.files } }),
    onSuccess: () => {
      toast.success("Files attached.");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const resolveMutation = useMutation({
    mutationFn: (id: string) =>
      resolve({ data: { escalationId: id, note: notes[id]?.trim() || null } }),
    onSuccess: () => {
      toast.success("Marked resolved — the customer now has to confirm.");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const confirmMutation = useMutation({
    mutationFn: (vars: { id: string; ok: boolean }) =>
      confirm({
        data: {
          escalationId: vars.id,
          ok: vars.ok,
          feedback: notes[vars.id]?.trim() || null,
        },
      }),
    onSuccess: (res) => {
      toast.success(
        res.status === "closed"
          ? "Thanks — the issue is closed."
          : "Reopened — the team will look at it again.",
      );
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const downloadCsv = () => {
    const header = ["When", "Issue", "Activity", "By", "Side", "Note"];
    const titleById = new Map(items.map((e) => [e.id, e.title]));
    const lines = [
      header.map(csvCell).join(","),
      ...events.map((ev) =>
        [
          new Date(ev.created_at).toLocaleString("en-IN"),
          titleById.get(ev.escalation_id) ?? "",
          ACTION_LABEL[ev.action] ?? ev.action,
          ev.actor_name ?? "",
          ev.actor_side ?? "",
          ev.note ?? "",
        ]
          .map(csvCell)
          .join(","),
      ),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `escalations-${projectId.slice(0, 8)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const printTimeline = () => {
    const rows = events
      .map(
        (ev) => `<tr>
          <td>${new Date(ev.created_at).toLocaleString("en-IN")}</td>
          <td>${ACTION_LABEL[ev.action] ?? ev.action}</td>
          <td>${ev.actor_name ?? "—"} (${ev.actor_side ?? "—"})</td>
          <td>${ev.note ?? ""}</td>
        </tr>`,
      )
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8" />
      <title>Escalation activity</title>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;color:#221f1a;padding:24px}
        h1{font-size:18px;margin:0 0 4px}
        p{color:#6b6459;font-size:12px;margin:0 0 16px}
        table{width:100%;border-collapse:collapse;font-size:12px}
        th,td{border:1px solid #ddd7ce;padding:6px 8px;text-align:left;vertical-align:top}
        th{background:#f6f3ee}
      </style></head><body>
      <h1>Escalation activity</h1>
      <p>Project ${projectId} · generated ${new Date().toLocaleString("en-IN")}</p>
      <table><thead><tr><th>When</th><th>Activity</th><th>By</th><th>Note</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="4">No activity yet.</td></tr>'}</tbody></table>
      <script>window.onload=function(){window.print()}</script>
      </body></html>`;
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      toast.error("Allow pop-ups to print the activity report.");
      return;
    }
    win.document.write(html);
    win.document.close();
  };

  return (
    <div className="border-border mt-4 border-t pt-4">
      <p className="eyebrow flex items-center gap-2">
        Escalations
        {items.some((e) => e.status !== "closed") && (
          <span className="bg-destructive/10 text-destructive inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold">
            <AlertTriangle className="size-3" />
            {items.filter((e) => e.status !== "closed").length} open
          </span>
        )}
      </p>

      {items.length === 0 ? (
        <p className="text-muted-foreground mt-1 text-sm">
          {mode === "customer"
            ? "No issues raised. If something goes wrong, escalate it below."
            : "No issues raised by the customer."}
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {items.map((e) => (
            <li
              key={e.id}
              className={`rounded-lg border p-3 text-sm ${
                e.status === "closed" ? "border-border" : "border-destructive/40 bg-destructive/5"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <EscalationDot status={e.status} />
                <span className="font-medium">{e.title}</span>
                <span className="text-muted-foreground text-xs">
                  {STATUS_LABEL[e.status] ?? e.status} ·{" "}
                  {new Date(e.created_at).toLocaleDateString("en-IN")}
                </span>
              </div>
              {e.details && <p className="text-muted-foreground mt-1.5">{e.details}</p>}
              {e.resolution_note && (
                <p className="mt-1.5 text-xs">Team note: {e.resolution_note}</p>
              )}
              {e.customer_feedback && (
                <p className="mt-1 text-xs">Customer note: {e.customer_feedback}</p>
              )}

              {(e.attachments ?? []).length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {(e.attachments ?? []).map((a) => (
                    <li key={a.id}>
                      {a.url ? (
                        <a
                          href={a.url}
                          target="_blank"
                          rel="noreferrer"
                          className="border-border hover:bg-accent inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                        >
                          {a.content_type?.startsWith("image/") ? (
                            <img
                              src={a.url}
                              alt={a.file_name}
                              className="size-8 rounded object-cover"
                            />
                          ) : (
                            <Paperclip className="size-3.5" />
                          )}
                          <span className="max-w-[10rem] truncate">{a.file_name}</span>
                        </a>
                      ) : hostingerFileId(a) ? (
                        <button
                          type="button"
                          onClick={() => void downloadHostingerIssueFile(hostingerFileId(a) ?? "").catch((err: Error) => toast.error(err.message))}
                          className="border-border hover:bg-accent inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                        >
                          <Paperclip className="size-3.5" />
                          <span className="max-w-[10rem] truncate">{a.file_name}</span>
                        </button>
                      ) : (
                        <span className="text-muted-foreground text-xs">{a.file_name}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {e.status !== "closed" && (
                <div className="mt-2">
                  <label className="text-muted-foreground text-xs" htmlFor={`files-${e.id}`}>
                    Add files
                  </label>
                  <Input
                    id={`files-${e.id}`}
                    type="file"
                    multiple
                    accept="image/*,application/pdf"
                    className="mt-1 max-w-xs"
                    disabled={attachMutation.isPending}
                    onChange={async (ev) => {
                      const files = await toPickedFiles(ev.target.files);
                      ev.target.value = "";
                      if (files.length) attachMutation.mutate({ id: e.id, files });
                    }}
                  />
                </div>
              )}

              {mode === "team" && e.status !== "closed" && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Input
                    value={notes[e.id] ?? ""}
                    onChange={(ev) => setNotes((n) => ({ ...n, [e.id]: ev.target.value }))}
                    placeholder="What did you fix?"
                    className="w-64"
                  />
                  <Button
                    size="sm"
                    onClick={() => resolveMutation.mutate(e.id)}
                    disabled={resolveMutation.isPending || e.status === "resolved"}
                  >
                    {e.status === "resolved" ? "Awaiting customer OK" : "Mark resolved"}
                  </Button>
                </div>
              )}

              {mode === "customer" && e.status === "resolved" && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Input
                    value={notes[e.id] ?? ""}
                    onChange={(ev) => setNotes((n) => ({ ...n, [e.id]: ev.target.value }))}
                    placeholder="Anything to add? (optional)"
                    className="w-56"
                  />
                  <Button
                    size="sm"
                    onClick={() => confirmMutation.mutate({ id: e.id, ok: true })}
                    disabled={confirmMutation.isPending}
                  >
                    <CheckCircle2 className="size-4" /> Yes, it's OK
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => confirmMutation.mutate({ id: e.id, ok: false })}
                    disabled={confirmMutation.isPending}
                  >
                    Not fixed yet
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {mode === "customer" && (
        <div className="mt-3 space-y-2">
          <select
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="border-input bg-background h-10 w-full rounded-md border px-3 text-sm"
            aria-label="Issue type"
          >
            <option value="">Select issue type…</option>
            {[
              "Timeline issue",
              "Work related issue",
              "Quality related issue",
              "Drawing related issue",
              "3D related issue",
            ].map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <Textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Tell us a little more (optional)"
            rows={3}
          />
          <div>
            <label className="text-muted-foreground text-xs" htmlFor="escalation-files">
              Photos or documents (up to 5)
            </label>
            <Input
              id="escalation-files"
              type="file"
              multiple
              accept="image/*,application/pdf"
              className="mt-1 max-w-xs"
              onChange={async (ev) => setNewFiles(await toPickedFiles(ev.target.files))}
            />
            {newFiles.length > 0 && (
              <p className="text-muted-foreground mt-1 text-xs">
                {newFiles.length} file{newFiles.length > 1 ? "s" : ""} ready to send.
              </p>
            )}
          </div>
          <Button
            size="sm"
            onClick={() => raiseMutation.mutate()}
            disabled={raiseMutation.isPending || title.trim().length < 4}
          >
            {raiseMutation.isPending ? "Sending…" : "Escalate this issue"}
          </Button>
        </div>
      )}

      <div className="border-border mt-5 border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            className="eyebrow"
            onClick={() => setShowTimeline((v) => !v)}
          >
            Activity timeline ({events.length})
          </button>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={downloadCsv}
              disabled={events.length === 0}
            >
              <Download className="size-4" /> CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={printTimeline}
              disabled={events.length === 0}
            >
              <Printer className="size-4" /> PDF
            </Button>
          </div>
        </div>

        {showTimeline &&
          (events.length === 0 ? (
            <p className="text-muted-foreground mt-2 text-sm">No activity yet.</p>
          ) : (
            <ol className="border-border mt-3 space-y-2 border-l pl-4 text-sm">
              {events.map((ev) => (
                <li key={ev.id} className="relative">
                  <span className="bg-border absolute -left-[1.35rem] top-2 size-2 rounded-full" />
                  <p>
                    <span className="font-medium">
                      {ACTION_LABEL[ev.action] ?? ev.action}
                    </span>{" "}
                    <span className="text-muted-foreground text-xs">
                      {ev.actor_name ?? "Someone"} · {ev.actor_side} ·{" "}
                      {new Date(ev.created_at).toLocaleString("en-IN")}
                    </span>
                  </p>
                  {ev.note && <p className="text-muted-foreground text-xs">{ev.note}</p>}
                </li>
              ))}
            </ol>
          ))}
      </div>
    </div>
  );
}
