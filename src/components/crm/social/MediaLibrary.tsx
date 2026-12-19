import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, Film, Image as ImageIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { socialWorkApi, type SocialLibraryFile } from "@/lib/crm/social";
import { fileSizeText as size } from "@/lib/crm/social-upload";
import { MediaPreview } from "./MediaPreview";
import { field, label, openSocialFile, previewKind, select, when } from "./shared";

const KINDS: Record<string, string> = { work: "Submitted work", brief: "Reference", footage: "Raw footage" };

/** Every file of the tasks this person can open, newest first. Files open only after the server checks access. */
export function MediaLibrary() {
  const [kind, setKind] = useState("");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState<SocialLibraryFile | null>(null);
  const library = useQuery({ queryKey: ["social-library"], queryFn: socialWorkApi.library });
  if (library.isError) return <p role="alert" className="text-sm text-destructive">{library.error.message}</p>;
  if (!library.data) return <p className="loading-state text-sm text-muted-foreground">Loading files…</p>;
  const term = search.trim().toLowerCase();
  const files = library.data.files.filter((f) => (!kind || f.kind === kind) && (!term || `${f.name} ${f.taskTitle} ${f.assignee ?? ""}`.toLowerCase().includes(term)));
  return (
    <section className="grid gap-4" aria-label="Media library">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={field}>Search<Input value={search} placeholder="File, task or employee" onChange={(e) => setSearch(e.target.value)} /></label>
        <label className={field}>Type<select className={select} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All files</option>{Object.entries(KINDS).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
      </div>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {files.map((f) => {
          const Icon = f.mime.startsWith("video/") ? Film : f.mime.startsWith("image/") ? ImageIcon : FileText;
          return (
            <li key={f.id}>
              <button type="button" onClick={() => (previewKind(f.mime) === "file" ? openSocialFile(f.id) : setShown(f))} className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-xl border bg-card p-4 text-left ring-ring transition-shadow hover:shadow-md focus-visible:ring-2">
                <Icon className="size-8 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{f.name}</span>
                  <span className="block truncate text-sm text-muted-foreground">{f.taskTitle} · {label(f.taskStatus)}</span>
                  <span className="block truncate text-xs text-muted-foreground">{KINDS[f.kind] ?? label(f.kind)} · {size(f.size)} · {f.uploadedBy ?? "—"} · {when(f.createdAt)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {!files.length && <p className="empty-state">{library.data.files.length ? "No files match." : "No files yet. Reference files, raw footage and submitted work appear here."}</p>}
      <Dialog open={!!shown} onOpenChange={(open) => { if (!open) setShown(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="truncate">{shown?.name}</DialogTitle>
            <DialogDescription>{shown ? `${shown.taskTitle} · ${KINDS[shown.kind] ?? label(shown.kind)} · ${size(shown.size)}` : ""}</DialogDescription>
          </DialogHeader>
          {shown && <MediaPreview key={shown.id} file={shown} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}
