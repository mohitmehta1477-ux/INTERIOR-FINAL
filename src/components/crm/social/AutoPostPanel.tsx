import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { socialApi, socialPublishingApi, type SocialDetail, type SocialPublishJob, type SocialPublishLogEntry } from "@/lib/crm/social";
import { ConfirmDelete } from "./ConfirmDelete";
import { ExternalPostForm } from "./ManualPostForm";
import { PostComposer } from "./PostComposer";
import { failureText, formatName, jobStatusLabel, logOutcomeText, platformName } from "./publish-text";

type Publication = SocialDetail["publications"][number];
const ALL_PLATFORMS = ["instagram", "youtube", "facebook"];
const BUSY = ["pending", "sending", "needs_check"];
const field = "grid gap-1 text-sm font-medium";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");
const onError = (error: Error) => toast.error(error.message);

interface TaskFile {
  id: string;
  name: string;
  mime: string;
}

/** One platform's post: its own status, the saved post ID and link, the last failure, and the actions its state allows. */
function JobRow({
  job, canManage, busy, onCancel, onRetry, onResolve, onDelete,
}: {
  job: SocialPublishJob;
  canManage: boolean;
  busy: boolean;
  onCancel: () => void;
  onRetry: () => void;
  onResolve: (outcome: "published" | "not_published", url: string) => void;
  onDelete: () => void;
}) {
  const [link, setLink] = useState("");
  return (
    <li className="grid gap-2 rounded-lg border p-3 text-sm">
      <p className="font-medium">
        {platformName(job.platform)} · {formatName(job.format)} · {jobStatusLabel(job.status, job.stage)}
      </p>
      <p className="text-xs text-muted-foreground">
        {job.format === "text" ? "Text only" : (job.fileName ?? "File removed")} · {job.status === "published" ? `posted ${when(job.finishedAt)}` : job.status === "cancelled" ? `cancelled ${when(job.finishedAt)}` : job.status === "failed" ? `stopped ${when(job.finishedAt)}` : `due ${when(job.runAt)}`}
        {job.attempts > 0 ? ` · ${job.attempts === 1 ? "1 attempt" : `${job.attempts} attempts`}` : ""}
        {job.visibility ? ` · ${job.visibility}` : ""}
        {job.externalId ? ` · post ID ${job.externalId}` : ""}
      </p>
      {job.title && job.platform === "youtube" && <p className="text-xs text-muted-foreground">Title: {job.title}</p>}
      {job.caption && <p className="whitespace-pre-wrap text-xs text-muted-foreground">Caption: {job.caption}</p>}
      {job.extraFiles.length > 0 && <p className="text-xs text-muted-foreground">With {job.extraFiles.length} more: {job.extraFiles.join(", ")}</p>}
      {job.thumbnailName && <p className="text-xs text-muted-foreground">Thumbnail: {job.thumbnailName}</p>}
      {job.tags.length > 0 && <p className="text-xs text-muted-foreground">Tags: {job.tags.join(", ")}</p>}
      {job.failure && job.status !== "published" && <p className="text-xs text-destructive">{job.status === "pending" ? `Will try again: ${failureText(job.failure)}` : failureText(job.failure)}</p>}
      {job.url && (
        <a href={job.url} target="_blank" rel="noreferrer" className="text-xs underline">
          Open post
        </a>
      )}
      {canManage && (job.status === "pending" || job.status === "failed") && (
        <div className="flex flex-wrap gap-2">
          {job.status === "failed" && <Button type="button" size="sm" disabled={busy} onClick={onRetry}>Retry {platformName(job.platform)}</Button>}
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCancel}>Cancel post</Button>
        </div>
      )}
      {canManage && ["published", "cancelled"].includes(job.status) && (
        <div><ConfirmDelete label={`Delete ${platformName(job.platform)} entry`} question="Delete this entry from the CRM? The post on the platform stays." busy={busy} onConfirm={onDelete} /></div>
      )}
      {canManage && job.status === "needs_check" && (
        <div className="grid gap-2">
          <label className={field}>
            Link of the post, if it is on {platformName(job.platform)}
            <Input type="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy || !link.startsWith("https://")} onClick={() => onResolve("published", link)}>
              It was posted — save link
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onResolve("not_published", "")}>
              It was not posted — try again
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/** A platform entry with no queued post behind it: a link recorded by hand, or an old reminder that never posted anything. */
function RecordedRow({ entry, canManage, busy, onDelete }: { entry: Publication; canManage: boolean; busy: boolean; onDelete: () => void }) {
  return (
    <li className="grid gap-2 rounded-lg border p-3 text-sm">
      <p className="font-medium">
        {platformName(entry.platform)} · {entry.status === "published" ? `Published outside the CRM · recorded ${when(entry.published_at)}` : "Old reminder — nothing will be posted. Delete it and schedule the post below."}
      </p>
      {entry.url && <a href={entry.url} target="_blank" rel="noreferrer" className="text-xs underline">Open post</a>}
      {canManage && <div><ConfirmDelete label={`Delete ${platformName(entry.platform)} entry`} question="Delete this entry from the CRM?" busy={busy} onConfirm={onDelete} /></div>}
    </li>
  );
}

/** Every attempt, newest first, with the reason and the platform's own words. Managers only; the server sends nobody else any. */
function PublishLog({ log }: { log: SocialPublishLogEntry[] }) {
  if (log.length === 0) return null;
  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Publishing log ({log.length})</summary>
      <ul className="mt-3 grid gap-2" aria-label="Publishing log">
        {log.map((line) => (
          <li key={`${line.platform}-${line.at}-${line.outcome}`} className="border-l-2 pl-3">
            <p className="font-medium">{platformName(line.platform)} · {logOutcomeText(line.outcome)}{line.attempt > 0 ? ` · attempt ${line.attempt}` : ""}</p>
            <p className="text-xs text-muted-foreground">{when(line.at)}</p>
            {line.reason && <p className="text-xs">{failureText(line.reason)}</p>}
            {line.detail && <p className="text-xs text-muted-foreground">{platformName(line.platform)} said: {line.detail}</p>}
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Publishing for one approved task. The CRM posts by itself through the connected accounts, now or at a chosen time,
 * and each platform has its own status, saved link, retries and log. Recording a link by hand is only a fallback for
 * content published outside the CRM. Managers act; the assignee only reads.
 */
export function AutoPostPanel({ taskId, files, publications, open, onSettings }: { taskId: string; files: TaskFile[]; publications: Publication[]; open: boolean; onSettings?: () => void }) {
  const qc = useQueryClient();
  const publishing = useQuery({ queryKey: ["social-publishing", taskId], queryFn: () => socialPublishingApi.read(taskId), retry: false, refetchInterval: (query) => {
    if (query.state.status === "error") return false;
    return query.state.data?.jobs.some((job) => job.status === "sending" || (job.status === "pending" && (!job.runAt || Date.parse(job.runAt) <= Date.now()))) ? 10000 : 60000;
  } });
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["social-publishing"] }),
      qc.invalidateQueries({ queryKey: ["social-board"] }),
      qc.invalidateQueries({ queryKey: ["social-detail"] }),
      qc.invalidateQueries({ queryKey: ["social-reports"] }),
      qc.invalidateQueries({ queryKey: ["social-monthly"] }),
    ]);
  };
  const cancel = useMutation({ mutationFn: socialPublishingApi.cancel, onSuccess: refresh, onError });
  const retry = useMutation({ mutationFn: socialPublishingApi.retry, onSuccess: async () => { await refresh(); toast.success("Sending again"); }, onError });
  const resolve = useMutation({ mutationFn: socialPublishingApi.resolve, onSuccess: refresh, onError });
  const remove = useMutation({ mutationFn: socialPublishingApi.deleteEntry, onSuccess: async () => { await refresh(); toast.success("Entry deleted"); }, onError });
  const record = useMutation({ mutationFn: (data: { platforms: string[]; urls: Record<string, string> }) => socialApi.change({ id: taskId, action: "publish", note: "", ...data }), onSuccess: async () => { await refresh(); toast.success("Link recorded"); }, onError });

  if (publishing.isError) return <p role="alert" className="text-sm text-destructive">{publishing.error.message}</p>;
  const data = publishing.data;
  if (!data) return <p className="loading-state text-sm text-muted-foreground">Loading publishing…</p>;
  const busy = cancel.isPending || retry.isPending || resolve.isPending || remove.isPending || record.isPending;
  const canAct = data.canManage && open;
  const live = data.jobs.filter((job) => job.status !== "cancelled" || !publications.some((p) => p.platform === job.platform));
  const recorded = publications.filter((p) => !data.jobs.some((job) => job.platform === p.platform && job.status !== "cancelled"));
  const external = ALL_PLATFORMS.filter((name) => !data.jobs.some((job) => job.platform === name && BUSY.includes(job.status)) && !publications.some((p) => p.platform === name && p.status === "published"));

  return (
    <section className="grid gap-3" aria-label="Publishing">
      {live.length + recorded.length > 0 ? (
        <ul className="grid gap-2" aria-label="Status by platform">
          {live.map((job) => (
            <JobRow
              key={job.platform}
              job={job}
              canManage={canAct}
              busy={busy}
              onCancel={() => cancel.mutate({ id: taskId, platform: job.platform })}
              onRetry={() => retry.mutate({ id: taskId, platform: job.platform })}
              onResolve={(outcome, url) => resolve.mutate({ id: taskId, platform: job.platform, outcome, ...(outcome === "published" ? { url } : {}) })}
              onDelete={() => remove.mutate({ id: taskId, platform: job.platform })}
            />
          ))}
          {recorded.map((entry) => <RecordedRow key={entry.platform} entry={entry} canManage={canAct} busy={busy} onDelete={() => remove.mutate({ id: taskId, platform: entry.platform })} />)}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing has been published or scheduled for this work yet.</p>
      )}
      {canAct && (!data.enabled || data.platforms.length === 0) && (
        <div role="status" className="grid gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
          <p>{!data.enabled ? "Automatic publishing is switched off, so nothing goes out from the CRM yet." : "No YouTube, Facebook or Instagram account is connected yet."} You can still prepare the post below. The Super Admin sorts this in Social Media → API settings.</p>
          {onSettings && <div><Button type="button" size="sm" onClick={onSettings}>Open API settings</Button></div>}
        </div>
      )}
      {open && !data.canManage && (
        <p role="status" className="rounded-lg border border-dashed p-3 text-sm">Your Manager publishes this work. Its status shows here once it is scheduled or published.</p>
      )}
      {canAct && <PostComposer taskId={taskId} files={files} data={data} onQueued={refresh} />}
      {canAct && <ExternalPostForm platforms={external} busy={busy} onRecord={(platforms, urls) => record.mutate({ platforms, urls })} />}
      {data.canManage && <PublishLog log={data.log} />}
    </section>
  );
}
