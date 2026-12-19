import type { SocialPublishing } from "@/lib/crm/social";

export interface PostFile { id: string; name: string; mime: string }
/** What a manager has picked for one platform. Anything that no longer fits the format is dropped by `postChoices`. */
export interface PostDraft { account?:string; category?:string; playlist?:string; kids?:boolean; format: string; fileId: string; extraIds: string[]; thumbId: string; title: string; visibility: string; caption: string; tags: string; later: boolean; runAt: string }
export const EMPTY_DRAFT: PostDraft = { format: "", fileId: "", extraIds: [], thumbId: "", title: "", visibility: "public", caption: "", tags: "", later: false, runAt: "" };

export const ALL_PLATFORMS = ["youtube", "facebook", "instagram"];

/** Where one platform stands for a new post: its connection line, and the reason it cannot be sent to right now, if any. */
export function platformState(data: SocialPublishing, platform: string): { status: string; blocked: string | null } {
  const account = data.accounts.find((item) => item.platform === platform);
  const connected = account?.connected ?? data.platforms.includes(platform);
  const status = !connected ? "Not connected" : account?.needsReconnect ? `Connected${account.name ? ` · ${account.name}` : ""} · needs Reconnect` : `Connected${account?.name ? ` · ${account.name}` : ""}`;
  if (data.jobs.some((job) => job.platform === platform && !["pending", "failed", "cancelled"].includes(job.status))) return { status, blocked: "This platform already has a post for this task." };
  if (!connected) return { status, blocked: "This account is not connected. The Super Admin connects it in Social Media → API settings." };
  if (!data.enabled) return { status, blocked: "Automatic publishing is switched off. The Super Admin switches it on in Social Media → API settings." };
  return { status, blocked: null };
}

/** Hashtags as typed ("#a, b") turned into clean tags. */
export const tagList = (text: string) => text.split(",").map((tag) => tag.trim().replace(/^#+/, "")).filter(Boolean);

const VIDEO = "video/mp4";
const MANY = ["multi_image", "carousel"];

/** The files, thumbnail and fields one platform's chosen format allows, with the draft's picks narrowed to them. */
export function postChoices(data: SocialPublishing, files: PostFile[], platform: string, draft: PostDraft) {
  const formats = data.formats[platform] ?? [];
  const format = formats.includes(draft.format) ? draft.format : (formats[0] ?? "");
  const accepted = data.media[platform] ?? [];
  const many = MANY.includes(format);
  const mainTypes = format === "story" ? accepted : format === "text" ? [] : many ? (data.carousel[platform] ?? []) : ["video", "short", "reel"].includes(format) ? [VIDEO] : accepted.filter((mime) => mime.startsWith("image/"));
  const mainChoices = files.filter((file) => mainTypes.includes(file.mime));
  const fileId = mainChoices.some((file) => file.id === draft.fileId) ? draft.fileId : (mainChoices.at(-1)?.id ?? "");
  const extraChoices = many && fileId ? files.filter((file) => file.id !== fileId && mainTypes.includes(file.mime)) : [];
  const extraIds = draft.extraIds.filter((id) => extraChoices.some((file) => file.id === id)).slice(0, 9);
  // A thumbnail (cover) goes with a single video; a Facebook Reel takes none.
  const thumbTypes = ["video", "short", "reel"].includes(format) && !(platform === "facebook" && format === "reel") ? (data.thumbnails[platform] ?? []) : [];
  const thumbChoices = fileId ? files.filter((file) => thumbTypes.includes(file.mime)) : [];
  const thumbId = thumbChoices.some((file) => file.id === draft.thumbId) ? draft.thumbId : "";
  const ready = format === "text" ? true : many ? Boolean(fileId) && extraIds.length > 0 : Boolean(fileId);
  return { formats, format, mainTypes, mainChoices, fileId, extraChoices, extraIds, thumbChoices, thumbId, many, ready };
}
