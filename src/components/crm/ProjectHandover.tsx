import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { ProjectQuotations } from "@/components/crm/ProjectQuotations";
import { FilePicker } from "@/components/crm/FilePicker";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { decideHandover, listHandovers, requestHandover } from "@/lib/handover.functions";
import { getClosureChecks } from "@/lib/execution.functions";
import { toText } from "@/lib/checked";

const STATUS: Record<string, string> = {
  pending: "Customer approval pending",
  approved_closed: "Approved — project closed",
  approved_execution: "Approved — execution quotation requested",
  rejected: "Changes requested",
};

const toB64 = (file: File) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.addEventListener("load", () => res(toText(r.result).split(",")[1] ?? ""));
    r.addEventListener("error", rej);
    r.readAsDataURL(file);
  });

interface Props {
  projectId: string;
  projectName?: string;
  /** Team view: can send handover and create execution quotation. */
  canManage?: boolean;
  isCustomer?: boolean;
  executionStarted?: boolean;
  isFinal?: boolean;
}

export function ProjectHandover({ projectId, projectName = "", canManage, isCustomer, executionStarted, isFinal = false }: Props) {
  const qc = useQueryClient();
  const list = useServerFn(listHandovers);
  const send = useServerFn(requestHandover);
  const decide = useServerFn(decideHandover);
  const check = useServerFn(getClosureChecks);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [custNote, setCustNote] = useState("");

  const q = useQuery({ queryKey: ["handovers", projectId], queryFn: () => list({ data: { projectId } }) });
  const checks = useQuery({ queryKey: ["closure-checks", projectId], queryFn: () => check({ data: { projectId } }), enabled: isFinal, refetchInterval: 60000 });
  const ready = !!checks.data && Object.values(checks.data).every(Boolean);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["handovers", projectId] });
    void qc.invalidateQueries({ queryKey: ["project-updates", projectId] });
    void qc.invalidateQueries({ queryKey: ["projects"] });
    void qc.invalidateQueries({ queryKey: ["closure-checks", projectId] });
  };

  const sendM = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Attach the complete project document.");
      if (file.size > 20 * 1024 * 1024) throw new Error("The file must not exceed 20 MB.");
      return send({
        data: {
          projectId,
          note: note || undefined,
          file: { name: file.name, type: file.type, dataBase64: await toB64(file) },
        },
      });
    },
    onSuccess: (r) => {
      toast.success(r.emailed ? "Handover sent by email and to the customer portal." : "Handover sent to the customer portal.");
      setFile(null);
      setNote("");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const decideM = useMutation({
    mutationFn: (v: { handoverId: string; decision: "close" | "execution" | "reject" }) =>
      decide({ data: { ...v, note: custNote || undefined } }),
    onSuccess: () => {
      toast.success("Thank you! Your decision has been sent to the team.");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rows = q.data ?? [];
  const active = rows.find((r) => r.status !== "rejected");
  const wantsExecution = rows.some((r) => r.status === "approved_execution");

  return (
    <section className="space-y-4">
      {isFinal && (
        <div className="border-border border-b pb-4">
          <h3 className="font-medium">Final site sign-off</h3>
          {checks.isError ? <p className="text-destructive text-sm">Completion checks could not be loaded.</p> : (
            <ul className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
              {([['headAssigned', 'Execution Head assigned'], ['dateSet', 'Completion date set'], ['tasksComplete', 'All tasks completed'], ['issuesClear', 'Open issues resolved'], ['duesClear', 'Finance dues cleared']] as const).map(([key, label]) => (
                <li key={key} className={checks.data?.[key] ? "text-success" : "text-muted-foreground"}>{checks.data?.[key] ? "✓" : "○"} {label}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!isCustomer && canManage && !active && (
        <div className="border-border bg-card rounded-lg border p-4">
          <p className="font-medium">{isFinal ? "Send final site handover" : "Send handover to customer"}</p>
          <p className="text-muted-foreground mt-1 text-sm">
            Full project document attach karein. Customer ko mail aur portal par approval request jayegi.
          </p>
          <div className="mt-3 space-y-3">
            <FilePicker
              label="Full project document"
              required
              hint="Any format, up to 20 MB"
              files={file ? [file] : []}
              onFiles={(f) => setFile(f[0] ?? null)}
            />
            <Textarea placeholder="Note for customer (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button onClick={() => sendM.mutate()} disabled={!file || sendM.isPending || (isFinal && !ready)}>
              {sendM.isPending ? "Sending…" : "Send handover"}
            </Button>
          </div>
        </div>
      )}

      {q.isLoading && <p className="loading-state text-muted-foreground text-sm">Loading…</p>}
      {q.isError && <p className="text-destructive text-sm">Handover could not be loaded. Please try again.</p>}
      {!q.isLoading && !q.isError && rows.length === 0 && (
        <p className="text-muted-foreground text-sm">
          {isCustomer ? `Your ${isFinal ? "final site" : "design"} handover will appear here once your team shares it.` : "Abhi tak handover nahi bheja gaya."}
        </p>
      )}

      {rows.map((r) =>
        isCustomer ? (
          <div
            key={r.id}
            className={`bg-card overflow-hidden rounded-xl border text-sm ${r.status === "pending" ? "border-primary/50 shadow-sm" : "border-border"}`}
          >
            <div className={`px-4 py-3 ${r.status === "pending" ? "bg-primary/10" : "bg-secondary/60"}`}>
              <p className="text-base font-semibold">
                {isFinal ? "Final site handover" : r.status === "pending" ? "Your design handover is ready" : "Design handover"}
              </p>
              <p className="text-muted-foreground mt-0.5 text-xs">
                Received {new Date(r.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
              </p>
            </div>
            <div className="space-y-4 p-4">
              {r.note && (
                <div>
                  <p className="text-muted-foreground text-xs uppercase tracking-wide">Message from your team</p>
                  <p className="mt-1 whitespace-pre-wrap">{r.note}</p>
                </div>
              )}
              {r.fileUrl && (
                <a
                  href={r.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="border-border hover:bg-secondary flex items-center justify-between gap-3 rounded-lg border p-3"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.file_name}</span>
                    <span className="text-muted-foreground text-xs">Full project document</span>
                  </span>
                  <span className="text-primary shrink-0 font-semibold">View / Download</span>
                </a>
              )}
              {r.status === "pending" ? (
                <div className="space-y-3">
                  <p className="font-medium">Please review the document and choose one option:</p>
                  <Textarea placeholder={isFinal ? "Comment — required when requesting changes" : "Any comment for the team (optional)"} value={custNote} onChange={(e) => setCustNote(e.target.value)} />
                  <div className="grid gap-2 sm:grid-cols-2">
                    {isFinal ? (
                      <>
                        <Button disabled={decideM.isPending || !ready} onClick={() => { if (confirm("Approve final site handover and close your execution project?")) decideM.mutate({ handoverId: r.id, decision: "close" }); }}>Approve & close project</Button>
                        <Button variant="outline" disabled={decideM.isPending || !custNote.trim()} onClick={() => decideM.mutate({ handoverId: r.id, decision: "reject" })}>Request changes</Button>
                      </>
                    ) : (
                      <>
                    <Button
                      className="h-auto w-full flex-col items-start gap-0.5 whitespace-normal py-3 text-left"
                      disabled={decideM.isPending}
                      onClick={() => decideM.mutate({ handoverId: r.id, decision: "execution" })}
                    >
                      <span>Approve & start execution</span>
                      <span className="text-xs font-normal opacity-80">We will share the execution quotation</span>
                    </Button>
                    <Button
                      variant="outline"
                      className="h-auto w-full flex-col items-start gap-0.5 whitespace-normal py-3 text-left"
                      disabled={decideM.isPending}
                      onClick={() => {
                        if (confirm("Approve the handover and close the project?"))
                          decideM.mutate({ handoverId: r.id, decision: "close" });
                      }}
                    >
                      <span>Approve & close project</span>
                      <span className="text-muted-foreground text-xs font-normal">Design work only, no execution</span>
                    </Button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-success/10 text-success rounded-lg p-3 font-medium">
                  {r.status === "approved_execution"
                    ? executionStarted
                      ? "Handover approved — execution payment confirmed and project started."
                      : "Approved — our team will share your execution quotation soon."
                    : r.status === "approved_closed"
                      ? "Approved — project closed. Thank you!"
                      : STATUS[r.status] ?? r.status}
                  {r.decided_at && (
                    <span className="text-muted-foreground block text-xs font-normal">
                      on {new Date(r.decided_at).toLocaleDateString("en-IN")}
                    </span>
                  )}
                </div>
              )}
              {r.customer_note && <p className="text-muted-foreground text-xs">Your comment: “{r.customer_note}”</p>}
            </div>
          </div>
        ) : (
        <div key={r.id} className="border-border bg-card rounded-lg border p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium">Project handover</p>
            <span className="bg-secondary rounded-full px-2.5 py-0.5 text-xs">{STATUS[r.status] ?? r.status}</span>
          </div>
          <p className="text-muted-foreground mt-1 text-xs">
            Sent {new Date(r.created_at).toLocaleDateString("en-IN")}
            {r.decided_at ? ` · decided ${new Date(r.decided_at).toLocaleDateString("en-IN")}` : ""}
            {r.execution_assigned_at ? " · assigned to Construction" : ""}
          </p>
          {r.note && <p className="mt-2">{r.note}</p>}
          {r.fileUrl && (
            <a href={r.fileUrl} target="_blank" rel="noreferrer" className="text-primary mt-2 inline-block underline">
              {r.file_name}
            </a>
          )}
          {r.customer_note && <p className="text-muted-foreground mt-2">Customer: “{r.customer_note}”</p>}
        </div>
        ),
      )}

      {!isCustomer && wantsExecution && !isFinal && (
        <div className="border-border bg-card rounded-lg border p-4">
          <p className="font-medium">Execution quotation</p>
          <p className="text-muted-foreground mt-1 text-sm">
            Customer ne execution quotation maangi hai. Yahan quotation banayein — payment Finance confirm karte hi
            project Construction head ko assign ho jayega.
          </p>
          <ProjectQuotations projectId={projectId} projectName={projectName} canQuote={!!canManage} />
        </div>
      )}
    </section>
  );
}
