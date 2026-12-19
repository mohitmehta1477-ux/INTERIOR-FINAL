import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { socialRequest, type SocialBoard } from "@/lib/crm/social";
import { Button } from "@/components/ui/button";
import { onError } from "./shared";
const cls = "w-full rounded-md border bg-background p-2";
const panel = "grid min-w-0 gap-3 rounded-xl border bg-card p-4 text-sm";
interface Item {
  views: string | null;
  subscribers: string | null;
  videos: string | null;
  id: string;
  kind: string;
  label: string;
  expires: string;
  network: string;
  owner: string;
  ending: string;
  destination: string;
  waiting: number;
  body: string;
  state: string;
  sent: string;
  created: string;
  campaign: string;
  stage: string;
  rating: string;
  projects: number;
  visits: number;
}
interface Result {
  images: { id: string; name: string }[];
  problem?: string;
  items: Item[];
  created?: string;
  title: string;
  description: string;
  etag: string;
  week: string[];
  creative: string;
  script: string;
  source: string;
  ad: string;
}
async function api<T = Result>(data: unknown) {
  const r = await socialRequest<T & { problem?: string }>("social-studio", data);
  if (r.problem) throw Error(r.problem);
  return r;
}
function useRead(op: string, id?: string, enabled = true) {
  return useQuery({
    queryKey: ["studio", op, id],
    queryFn: () => api({ op, id }),
    enabled,
    retry: false,
    staleTime: 0,
  });
}
function useAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (data: unknown) => api(data),
    onError,
    retry: false,
    onSuccess: async (r) => {
      if (!r.week && !r.items) toast.success(r.created ? "Audience created · " + r.created : "Saved");
      await Promise.all(
        ["studio", "social-admin", "social-board", "social-library", "hr-admin", "ads-options"].map((k) =>
          client.invalidateQueries({ queryKey: [k] }),
        ),
      );
    },
  });
}
export function Bin({ hr = false }: { hr?: boolean }) {
  const q = useRead("bin"),
    act = useAction();
  const rows = q.data?.items.filter((r) => ["offers", "reviews", "documents"].includes(r.kind) === hr);
  return (
    <details className={panel}>
      <summary className="cursor-pointer font-medium">Recycle bin · 30 days ({rows?.length ?? 0})</summary>
      <p>Expiry in UTC. Restore the parent task before a separate file. Shared links are not restored.</p>
      {q.error?.message}
      {rows?.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 border-t py-2">
          <span className="flex-1">
            {r.kind} · {r.label} · {r.expires}
          </span>
          <Button
            size="sm"
            disabled={act.isPending}
            onClick={() => act.mutate({ op: "restore", id: r.id }, { onSuccess: () => window.location.reload() })}
          >
            Restore
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={act.isPending}
            onClick={() => {
              if (window.prompt("Permanently remove " + r.label + "? Type DELETE") === "DELETE")
                act.mutate({ op: "purge", id: r.id, confirm: "DELETE" });
            }}
          >
            Erase
          </Button>
        </div>
      ))}
    </details>
  );
}
function Thread({ id }: { id: string }) {
  const q = useRead("history", id),
    act = useAction(),
    [text, setText] = useState("");
  return (
    <div className={panel}>
      <strong>Latest 100 messages · UTC</strong>
      {q.error?.message}
      <div className="max-h-72 overflow-y-auto">
        {q.data?.items.map((r) => (
          <p className="border-b py-2 break-words" key={r.id}>
            <small>
              {r.sent} · {r.state}
            </small>
            <br />
            {r.body}
          </p>
        ))}
      </div>
      <textarea
        className={cls}
        placeholder="Reply within 24 hours"
        value={text}
        maxLength={1000}
        onChange={(e) => setText(e.target.value)}
      />
      <Button
        disabled={!text.trim() || act.isPending}
        onClick={() => {
          if (window.confirm("Send this message to the customer?"))
            act.mutate({ op: "send", id, text }, { onSuccess: () => setText("") });
        }}
      >
        Send reply
      </Button>
    </div>
  );
}
function Inbox({ board }: { board: SocialBoard }) {
  const q = useRead("threads"),
    act = useAction(),
    [id, setId] = useState("");
  return (
    <div className={panel}>
      <div>
        <Button
          variant="outline"
          disabled={q.isFetching}
          onClick={() => {
            setId("");
            void q.refetch();
          }}
        >
          Refresh inbox
        </Button>
      </div>
      {q.error?.message}
      {q.data?.items.length === 0 && <p>No visible text messages. New messages appear after webhook setup.</p>}
      {q.data?.items.map((r) => (
        <div className="grid gap-2 border-t py-2" key={r.id}>
          <button type="button" className="text-left" onClick={() => setId(id === r.id ? "" : r.id)}>
            {r.network} · {r.destination} · Customer …{r.ending} {r.waiting ? " · Awaiting reply" : ""}
          </button>
          {board.isHead || board.isSuperAdmin ? (
            <select
              aria-label="Assign conversation"
              className={cls}
              value={r.owner ?? ""}
              disabled={act.isPending}
              onChange={(e) => act.mutate({ op: "assign", id: r.id, owner: e.target.value })}
            >
              <option value="" disabled>
                Assign conversation
              </option>
              {board.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          ) : null}
          {id === r.id && <Thread id={id} />}
        </div>
      ))}
    </div>
  );
}
export function Studio({ board }: { board: SocialBoard }) {
  const [open, setOpen] = useState(false),
    [points, setPoints] = useState("");
  const act = useAction(),
    r = act.data;
  return (
    <div className="grid gap-3">
      <details className={panel} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer font-medium">Team inbox · Facebook, Instagram & WhatsApp</summary>
        {open && <Inbox board={board} />}
      </details>
      <details className={panel}>
        <summary className="cursor-pointer font-medium">Plan a week · script, creative & ad copy</summary>
        <p>
          Use public facts only. When AI is enabled this text goes to the writing provider. Nothing is scheduled or sent
          to customers.
        </p>
        <textarea
          className={cls}
          placeholder="Example · Modular kitchen with corner drawers"
          value={points}
          maxLength={700}
          onChange={(e) => setPoints(e.target.value)}
        />
        <Button disabled={points.trim().length < 3 || act.isPending} onClick={() => act.mutate({ op: "plan", points })}>
          {act.isPending ? "Writing…" : "Suggest a plan"}
        </Button>
        {r && (
          <div className="grid gap-2" key={act.submittedAt}>
            <b>{r.source} suggestions · copy edits before leaving</b>
            {[r.script, r.creative, r.ad, ...r.week].map((line, i) => (
              <label key={i}>
                {["Script", "Shot list", "Ad text"][i] ?? "Day " + (i - 2)}
                <textarea className={cls} defaultValue={line} />
              </label>
            ))}
          </div>
        )}
      </details>
    </div>
  );
}
export function Quality() {
  const [open, setOpen] = useState(false);
  const q = useRead("quality", undefined, open),
    act = useAction();
  return (
    <details className={panel} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">Ad enquiries · marketing review</summary>
      <p>Latest 200 · used project visits and linked projects. Labels stay in Marketing.</p>
      {q.error?.message}
      {q.data?.items.map((r) => (
        <div key={r.id} className="grid items-center gap-2 border-t py-2 sm:grid-cols-[1fr_9rem]">
          <p>
            {r.campaign} · #{r.id.slice(0, 8)} · {r.stage} · {r.created} UTC
            <br />
            {r.projects} projects · {r.visits} visits
          </p>
          <select
            aria-label="Quality"
            className={cls}
            value={r.rating}
            disabled={act.isPending}
            onChange={(e) => act.mutate({ op: "label", id: r.id, rating: e.target.value })}
          >
            {["Unreviewed", "Genuine", "Invalid", "Duplicate"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </div>
      ))}
    </details>
  );
}
export function Audience() {
  const [name, setName] = useState(""),
    [source, setSource] = useState(""),
    [account, setAccount] = useState(""),
    [type, setType] = useState("website");
  const act = useAction();
  return (
    <details className={panel}>
      <summary className="cursor-pointer font-medium">Create a Meta audience</summary>
      <div className="grid gap-2">
        <select
          className={cls}
          aria-label="Audience type"
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setSource("");
          }}
        >
          <option value="website">Website visitors · last 30 days</option>
          <option value="lookalike">Lookalike · India 1%</option>
        </select>
        <input
          className={cls}
          placeholder="Connected Meta ad account ID"
          value={account}
          onChange={(e) => setAccount(e.target.value)}
        />
        <input
          className={cls}
          placeholder={type === "website" ? "Pixel ID" : "Source audience ID"}
          value={source}
          onChange={(e) => setSource(e.target.value)}
        />
        <input className={cls} placeholder="New audience name" value={name} onChange={(e) => setName(e.target.value)} />
        <Button
          disabled={act.isPending || !name.trim() || !source || !account}
          onClick={() => {
            if (
              window.confirm(
                "Create " + name + " in Meta account " + account + "? Confirm you have consent to use this source.",
              )
            )
              act.mutate({ op: "audience", type, account, source, name, consent: true });
          }}
        >
          Create in Meta
        </Button>
      </div>
    </details>
  );
}
export function VideoEditor({ id }: { id: string }) {
  const q = useRead("video", id, false),
    act = useAction();
  const [file, setFile] = useState("");
  const [title, setTitle] = useState(""),
    [description, setDescription] = useState("");
  return (
    <details className={panel}>
      <summary className="cursor-pointer">Edit live YouTube details</summary>
      <Button
        variant="outline"
        disabled={q.isFetching}
        onClick={async () => {
          const r = await q.refetch();
          if (r.isSuccess) {
            setTitle(r.data.title);
            setDescription(r.data.description);
          }
        }}
      >
        Load current text
      </Button>
      {q.error?.message}
      {q.isSuccess && (
        <>
          <input
            aria-label="Live title"
            className={cls}
            value={title}
            maxLength={100}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            aria-label="Live description"
            className={cls}
            maxLength={5000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Button
            disabled={act.isPending || !title.trim()}
            onClick={() => {
              if (window.prompt("Change the live YouTube video “" + q.data.title + "”? Type UPDATE") === "UPDATE")
                act.mutate({ op: "updateVideo", id, title, description, etag: q.data.etag, confirm: "UPDATE" });
            }}
          >
            Update on YouTube
          </Button>
          {q.data.images.length > 0 && (
            <>
              <select
                className={cls}
                aria-label="Thumbnail from task"
                value={file}
                onChange={(e) => setFile(e.target.value)}
              >
                <option value="">Choose a thumbnail from this task</option>
                {q.data.images.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
              <Button
                variant="outline"
                disabled={!file || act.isPending}
                onClick={() => {
                  if (window.prompt("Change live thumbnail? Type UPDATE") === "UPDATE")
                    act.mutate({ op: "thumbnail", id, file, etag: q.data.etag, confirm: "UPDATE" });
                }}
              >
                Replace thumbnail
              </Button>
            </>
          )}
        </>
      )}
    </details>
  );
}
type Row = Record<string, string | number | null>;
export function useStats(op: string, enabled: boolean) {
  return useQuery({
    queryKey: ["studio", op],
    queryFn: () => api<{ items: Row[]; worker: number | null; queue: Row[] }>({ op }),
    enabled,
    retry: false,
  });
}
export function Benchmark() {
  const [channel, setChannel] = useState("");
  const act = useAction();
  return (
    <details className={panel}>
      <summary className="cursor-pointer">Compare public YouTube channels</summary>
      <input
        className={cls}
        placeholder="Other public channel ID starting UC"
        value={channel}
        onChange={(e) => setChannel(e.target.value.trim())}
      />
      <Button
        variant="outline"
        disabled={act.isPending || !/^UC[A-Za-z0-9_-]{22}$/.test(channel)}
        onClick={() => act.mutate({ op: "benchmark", channel })}
      >
        Compare with main channel
      </Button>
      {act.data?.items.map((r) => (
        <p key={r.id}>
          <b>{r.label}</b> · {r.subscribers ?? "—"} subscribers · {r.videos ?? "—"} videos · {r.views ?? "—"} views
        </p>
      ))}
    </details>
  );
}
