import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { SOCIAL_UPLOAD_ACCEPT, fileSizeText, limitsText, sendFile, socialUploadApi, socialUploadTransport, uploadProblem, type SocialUploadKind } from "@/lib/crm/social-upload";
import { field } from "./shared";

type Stage = "uploading" | "failed" | "done" | "cancelled";
interface Row { key: string; name: string; size: number; sent: number; stage: Stage; error: string | null }
interface Job { file: File; uploadId: string | undefined; controller: AbortController | null }
const STAGE_TEXT: Record<Stage, string> = { uploading: "Uploading", failed: "Stopped", done: "Uploaded", cancelled: "Cancelled" };

/** Keeps the uploads of one task: progress, cancel, and retry that carries on from where a failed upload stopped. */
function useUploads(taskId: string, kind: SocialUploadKind, onUploaded: (fileId: string, name: string) => void) {
  const [rows, setRows] = useState<Row[]>([]);
  const jobs = useRef(new Map<string, Job>());
  const done = useRef(onUploaded);
  useEffect(() => { done.current = onUploaded; }, [onUploaded]);
  // Closing the window stops what is still being sent; the server clears unfinished uploads later.
  useEffect(() => { const all = jobs.current; return () => { for (const job of all.values()) job.controller?.abort(); }; }, []);
  const patch = (key: string, change: Partial<Row>) => setRows((list) => list.map((row) => (row.key === key ? { ...row, ...change } : row)));

  async function run(key: string) {
    const job = jobs.current.get(key);
    if (!job) return;
    const controller = new AbortController();
    job.controller = controller;
    patch(key, { stage: "uploading", error: null });
    try {
      const fileId = await sendFile(socialUploadTransport, { taskId, kind, file: job.file, resume: job.uploadId, signal: controller.signal, onStarted: (id) => { job.uploadId = id; }, onProgress: (sent) => patch(key, { sent }) });
      patch(key, { stage: "done", sent: job.file.size });
      jobs.current.delete(key);
      done.current(fileId, job.file.name);
    } catch (error) {
      if (controller.signal.aborted) return;
      patch(key, { stage: "failed", error: error instanceof Error ? error.message : "The upload stopped." });
    } finally { job.controller = null; }
  }
  function add(files: File[], problem: (file: File) => string | null) {
    const added = files.map((file) => ({ key: crypto.randomUUID(), file, error: problem(file) }));
    setRows((list) => [...list, ...added.map(({ key, file, error }): Row => ({ key, name: file.name, size: file.size, sent: 0, stage: error ? "failed" : "uploading", error }))]);
    for (const { key, file, error } of added) if (!error) { jobs.current.set(key, { file, uploadId: undefined, controller: null }); void run(key); }
  }
  function cancel(key: string) {
    const job = jobs.current.get(key);
    job?.controller?.abort();
    if (job?.uploadId) void socialUploadTransport.cancel(job.uploadId).catch(() => undefined);
    jobs.current.delete(key);
    patch(key, { stage: "cancelled", error: null });
  }
  const retry = (key: string) => { void run(key); };
  const dismiss = (key: string) => setRows((list) => list.filter((row) => row.key !== key));
  const canRetry = (key: string) => jobs.current.has(key);
  return { rows, add, cancel, retry, dismiss, canRetry };
}

/** Adds files to a task: large videos go up in pieces with progress, Cancel and Retry. */
export function MediaUploader({ taskId, kind, title, multiple = true, onUploaded }: { taskId: string; kind: SocialUploadKind; title: string; multiple?: boolean; onUploaded: (fileId: string, name: string) => void }) {
  const limits = useQuery({ queryKey: ["social-upload-limits"], queryFn: socialUploadApi.limits, staleTime: 60000 });
  const uploads = useUploads(taskId, kind, onUploaded);
  return (
    <div className="grid gap-2">
      <label className={field}>
        {title}
        <Input type="file" multiple={multiple} accept={SOCIAL_UPLOAD_ACCEPT} disabled={!limits.data} onChange={(e) => { const data = limits.data; const files = Array.from(e.target.files ?? []); if (data && files.length) uploads.add(files, (file) => uploadProblem(file, data)); e.target.value = ""; }} />
        <span className="text-xs font-normal text-muted-foreground">{limits.isError ? limits.error.message : limits.data ? `${limitsText(limits.data)} You can keep working while a file uploads.` : "Checking upload limits…"}</span>
      </label>
      {uploads.rows.length > 0 && (
        <ul className="grid gap-2" aria-label="Uploads">
          {uploads.rows.map((row) => {
            const percent = row.size ? Math.min(100, Math.floor((row.sent / row.size) * 100)) : 0;
            return (
              <li key={row.key} className="grid gap-1 rounded-lg border p-3 text-sm">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                  <p className="min-w-0 truncate font-medium">{row.name}</p>
                  <div className="flex shrink-0 gap-1">
                    {row.stage === "failed" && uploads.canRetry(row.key) && <Button type="button" size="sm" variant="outline" onClick={() => uploads.retry(row.key)}><RotateCcw className="size-4" />Retry</Button>}
                    {(row.stage === "uploading" || (row.stage === "failed" && uploads.canRetry(row.key))) && <Button type="button" size="sm" variant="ghost" onClick={() => uploads.cancel(row.key)}><X className="size-4" />Cancel</Button>}
                    {(row.stage === "done" || row.stage === "cancelled" || (row.stage === "failed" && !uploads.canRetry(row.key))) && <Button type="button" size="sm" variant="ghost" aria-label={`Hide ${row.name}`} onClick={() => uploads.dismiss(row.key)}><X className="size-4" /></Button>}
                  </div>
                </div>
                {row.stage !== "cancelled" && !(row.stage === "failed" && !uploads.canRetry(row.key)) && <Progress value={percent} aria-label={`${row.name} upload progress`} />}
                <p className="text-xs text-muted-foreground" role={row.stage === "failed" ? "alert" : "status"}>
                  {STAGE_TEXT[row.stage]} · {row.stage === "uploading" || (row.stage === "failed" && row.sent > 0) ? `${fileSizeText(row.sent)} of ${fileSizeText(row.size)} (${percent}%)` : fileSizeText(row.size)}
                  {row.error ? ` · ${row.error}` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
