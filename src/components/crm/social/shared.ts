import { toast } from "sonner";

export const field = "grid gap-1 text-sm font-medium";
export const select = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
export const label = (s: string) => s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
export const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");
export const onError = (error: Error) => toast.error(error.message);
/** Stages in which a Manager can still send approved work to a platform from the task window. */
export const READY_TO_PUBLISH = ["approved", "scheduled"];
/** The stage as people read it: approved work says what comes next, so nobody looks for a missing step. */
export const statusText = (status: string) => (status === "approved" ? "Approved · ready to publish" : label(status));
/** Approved content holds only work with its final approval; work forwarded to the Head waits in Head review. */
export const approvedContent = <T extends { status: string }>(tasks: T[]) => tasks.filter((task) => task.status === "approved");
/** The same rule the server uses everywhere: work is done from its final approval; late means unapproved and past its deadline. */
export const DONE_STATUSES = ["approved", "scheduled", "published", "completed"];
export const workDone = (status: string) => DONE_STATUSES.includes(status);
export const isOverdue = (task: { status: string; deadline: string }, now: number) => !workDone(task.status) && new Date(task.deadline).getTime() < now;
export const STATUSES = ["assigned", "in_progress", "submitted", "under_review", "head_review", "revision_required", "approved", "scheduled", "published", "completed"];

/** "2h 05m" for tracked working time. */
export function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** Opens a private file in a new tab. The server checks access to its task and streams it, so a long video plays without being downloaded first. */
export function openSocialFile(id: string): void {
  window.open(socialFileUrl(id), "_blank", "noopener");
}

/** The private address of a file. Every request to it is checked against the signed-in person's access to its task. */
export function socialFileUrl(id: string, download = false): string {
  return `/api/hostinger/social-media/${encodeURIComponent(id)}${download ? "?download" : ""}`;
}

/** How a file is shown in place: played, shown as a picture, or only offered to open. */
export function previewKind(mime: string): "video" | "image" | "file" {
  if (mime.startsWith("video/")) return "video";
  return mime.startsWith("image/") ? "image" : "file";
}
