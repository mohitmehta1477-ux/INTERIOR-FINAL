import { useRef, useState } from "react";
import { toast } from "sonner";
import { Download, ExternalLink, Maximize } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fileSizeText } from "@/lib/crm/social-upload";
import { ConfirmDelete } from "./ConfirmDelete";
import { openSocialFile, previewKind, socialFileUrl } from "./shared";

type PreviewFile = { id: string; name: string; mime: string };
const KIND_TEXT: Record<string, string> = { brief: "Reference · ", footage: "Raw footage · " };

/**
 * Plays a video or shows an image in place. The file comes from the same private address as before,
 * so the server checks the person's access to its task on every request and streams it in pieces.
 */
export function MediaPreview({ file }: { file: PreviewFile }) {
  const image = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(false);
  const kind = previewKind(file.mime);
  const url = socialFileUrl(file.id);
  const fullScreen = () => {
    const shown = image.current;
    if (!shown) return;
    shown.requestFullscreen().catch(() => toast.error("Full screen is not available in this browser."));
  };
  return (
    <div className="grid gap-2">
      {failed && <p role="alert" className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">This file cannot be shown here. Download it to open it on your device.</p>}
      {!failed && kind === "video" && (
        <video controls playsInline preload="metadata" src={url} aria-label={file.name} className="max-h-[60vh] w-full rounded-lg bg-black" onError={() => setFailed(true)}>
          <track kind="captions" />
        </video>
      )}
      {!failed && kind === "image" && <img ref={image} src={url} alt={file.name} loading="lazy" className="max-h-[60vh] w-full rounded-lg bg-muted object-contain" onError={() => setFailed(true)} />}
      <div className="flex flex-wrap gap-2">
        {!failed && kind === "image" && <Button type="button" size="sm" variant="outline" onClick={fullScreen}><Maximize className="size-4" />Full screen</Button>}
        <Button asChild size="sm" variant="outline"><a href={socialFileUrl(file.id, true)} download={file.name}><Download className="size-4" />Download</a></Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => openSocialFile(file.id)}><ExternalLink className="size-4" />Open in new tab</Button>
      </div>
    </div>
  );
}

/** The files of an open task: videos and images play in place, other files open as before. */
export function TaskFiles({ files, onDelete, busy = false }: { files: (PreviewFile & { kind: string; size: number })[]; onDelete?: ((id: string) => void) | undefined; busy?: boolean }) {
  return (
    <>
      {files.map((f) => {
        const title = `${KIND_TEXT[f.kind] ?? ""}${f.name} · ${fileSizeText(f.size)}`;
        const remove = onDelete && <ConfirmDelete label={`Delete file ${f.name}`} question="Delete this file for good?" busy={busy} onConfirm={() => onDelete(f.id)} />;
        if (previewKind(f.mime) === "file") return (
          <div key={f.id} className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => openSocialFile(f.id)}>{title}</Button>
            {remove}
          </div>
        );
        return (
          <div key={f.id} className="grid gap-2 rounded-lg border p-3">
            <p className="truncate text-sm font-medium">{title}</p>
            <MediaPreview file={f} />
            {remove && <div>{remove}</div>}
          </div>
        );
      })}
    </>
  );
}
