/**
 * Large Social Media files are sent to the server in pieces. A failed piece is tried again a few times on its
 * own; after that the person presses Retry and the upload carries on from where the server says it stopped.
 */
import { socialRequest } from "@/lib/crm/social";

export type SocialUploadKind = "brief" | "footage" | "work";
export interface SocialUploadLimits { videoMb: number; imageMb: number; documentMb: number; ceilingMb: number; chunkBytes: number; canEdit: boolean; freeBytes?: number | null }
export const SOCIAL_UPLOAD_TYPES = ["image/png", "image/jpeg", "image/webp", "application/pdf", "video/mp4", "video/quicktime"];
export const SOCIAL_UPLOAD_ACCEPT = `${SOCIAL_UPLOAD_TYPES.join(",")},.mov`;

const MB = 1024 * 1024;
export const fileSizeText = (bytes: number) => (bytes >= 1024 * MB ? `${(bytes / (1024 * MB)).toFixed(2)} GB` : bytes >= MB ? `${(bytes / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const mbText = (mb: number) => (mb >= 1024 ? `${Number((mb / 1024).toFixed(1))} GB` : `${mb} MB`);
export const limitsText = (limits: SocialUploadLimits) => `Videos (MP4, MOV) up to ${mbText(limits.videoMb)}, images (JPG, PNG, WEBP) up to ${mbText(limits.imageMb)}, PDF up to ${mbText(limits.documentMb)}.`;
/** Browsers sometimes give a .mov file no type; the server still checks the file's own first bytes. */
export const uploadType = (file: { name: string; type: string }) => file.type || (/\.mov$/i.test(file.name) ? "video/quicktime" : /\.mp4$/i.test(file.name) ? "video/mp4" : "");
/** Why this file cannot be sent, or null. The server checks the same limits again. */
export function uploadProblem(file: { name: string; type: string; size: number }, limits: SocialUploadLimits): string | null {
  const type = uploadType(file);
  if (!SOCIAL_UPLOAD_TYPES.includes(type)) return "Only JPG, PNG, WEBP, PDF, MP4 or MOV files can be added.";
  if (file.size === 0) return "This file is empty.";
  const limitMb = type.startsWith("video/") ? limits.videoMb : type.startsWith("image/") ? limits.imageMb : limits.documentMb;
  return file.size > limitMb * MB ? `This file is ${fileSizeText(file.size)}; the limit for its type is ${mbText(limitMb)}.` : null;
}

interface PieceReply { ok: boolean; received: number }
/** The calls an upload makes. `piece` rejects with UploadRefused when the server will never accept it, and with any other error when the connection failed. */
export interface UploadTransport {
  start: (input: { id: string; kind: SocialUploadKind; name: string; mime: string; size: number }) => Promise<{ uploadId: string; chunkBytes: number; received: number }>;
  status: (uploadId: string) => Promise<{ status: string; received: number; chunkBytes: number; fileId: string | null }>;
  piece: (uploadId: string, offset: number, data: Blob, signal: AbortSignal) => Promise<PieceReply>;
  finish: (uploadId: string) => Promise<{ id: string }>;
  cancel: (uploadId: string) => Promise<unknown>;
}
export class UploadRefused extends Error {}

export const socialUploadApi = {
  limits: () => socialRequest<SocialUploadLimits>("social-upload-limits"),
  saveLimits: (data: { videoMb: number; imageMb: number; documentMb: number }) => socialRequest<SocialUploadLimits>("social-save-upload-limits", data),
};

export const socialUploadTransport: UploadTransport = {
  start: (input) => socialRequest("social-upload-start", input),
  status: (uploadId) => socialRequest("social-upload-status", { uploadId }),
  finish: (uploadId) => socialRequest("social-upload-finish", { uploadId }),
  cancel: (uploadId) => socialRequest("social-upload-cancel", { uploadId }),
  piece: async (uploadId, offset, data, signal) => {
    const res = await fetch("/api/hostinger/social-upload", { method: "POST", credentials: "same-origin", signal, headers: { "content-type": "application/octet-stream", "x-upload-id": uploadId, "x-upload-offset": String(offset) }, body: data });
    const body: { ok?: boolean; received?: number; error?: string } = await res.json();
    if (typeof body.received === "number") return { ok: body.ok === true, received: body.received };
    // 5xx and 429 are worth another try; anything else (signed out, no permission, upload closed) is final.
    if (res.status >= 500 || res.status === 429) throw new Error(body.error ?? "The server could not take this piece.");
    throw new UploadRefused(body.error ?? "The upload was refused.");
  },
};

export interface SendFileInput {
  taskId: string;
  kind: SocialUploadKind;
  file: File;
  /** An earlier upload of this same file to carry on with. */
  resume?: string | undefined;
  signal: AbortSignal;
  onStarted?: (uploadId: string) => void;
  onProgress?: (sentBytes: number) => void;
  attempts?: number;
  wait?: (ms: number) => Promise<void>;
}
const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
const STOPPED = "The connection kept failing. Press Retry to carry on from where it stopped.";

/** Sends one file piece by piece and returns the stored file's ID. */
export async function sendFile(transport: UploadTransport, input: SendFileInput): Promise<string> {
  const { file, signal, attempts = 4, wait = pause } = input;
  let uploadId = input.resume, received = 0, chunkBytes = 0;
  if (uploadId) {
    const state = await transport.status(uploadId);
    if (state.status === "complete" && state.fileId) return state.fileId;
    if (state.status === "uploading") { received = state.received; chunkBytes = state.chunkBytes; } else uploadId = undefined;
  }
  if (!uploadId) {
    const started = await transport.start({ id: input.taskId, kind: input.kind, name: file.name.slice(0, 200), mime: uploadType(file), size: file.size });
    uploadId = started.uploadId; received = started.received; chunkBytes = started.chunkBytes;
  }
  input.onStarted?.(uploadId);
  input.onProgress?.(received);
  let failures = 0;
  while (received < file.size) {
    signal.throwIfAborted();
    try {
      const reply = await transport.piece(uploadId, received, file.slice(received, received + chunkBytes), signal);
      received = reply.received;
      failures = reply.ok ? 0 : failures + 1;
    } catch (error) {
      if (signal.aborted || error instanceof UploadRefused) throw error;
      failures += 1;
      if (failures < attempts) {
        await wait(1000 * 2 ** (failures - 1));
        // Ask where the upload stands: the piece may have arrived even though its reply was lost.
        received = await transport.status(uploadId).then((state) => state.received, () => received);
      }
    }
    if (failures >= attempts) throw new Error(STOPPED);
    input.onProgress?.(received);
  }
  for (let attempt = 1; ; attempt += 1) {
    signal.throwIfAborted();
    try { return (await transport.finish(uploadId)).id; }
    catch (error) {
      // Finishing twice is safe, so a lost reply is simply asked for again; a refusal from the server is final.
      const lost = error instanceof TypeError;
      if (!lost || attempt >= attempts) throw lost ? new Error(STOPPED) : error;
      await wait(1000 * 2 ** (attempt - 1));
    }
  }
}
