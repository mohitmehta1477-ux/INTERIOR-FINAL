import { type DbClient } from "@/lib/db-client";
/** Server-only helpers for the escalation flow (files + activity log). */

export const ESCALATION_BUCKET = "escalation-files";

export function decodeBase64(input: string): Uint8Array {
  const clean = input.includes(",") ? input.slice(input.indexOf(",") + 1) : input;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function extensionFor(contentType: string, fileName?: string | null): string {
  const fromName = fileName?.includes(".") ? fileName.split(".").pop() : null;
  if (fromName && fromName.length <= 5) return fromName.toLowerCase();
  if (contentType.includes("png")) return "png";
  if (contentType.includes("pdf")) return "pdf";
  if (contentType.includes("webp")) return "webp";
  return "jpg";
}

/** One-hour signed URL so private files never leak through a public bucket. */
export async function signedFileUrl(admin: DbClient, path: string | null | undefined) {
  if (!path) return null;
  const { data } = await admin.storage
    .from(ESCALATION_BUCKET)
    .createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}

export async function actorLabel(admin: DbClient, userId: string | null) {
  if (!userId) return null;
  const { data } = await admin
    .from("profiles")
    .select("full_name, email")
    .eq("id", userId)
    .maybeSingle();
  return data?.full_name || data?.email || null;
}

/** Appends one row to the escalation audit trail. Never throws the flow. */
export async function logEscalationEvent(
  admin: DbClient,
  input: {
    escalationId: string;
    projectId: string;
    action: string;
    note?: string | null;
    actorId: string | null;
    actorName?: string | null;
    actorSide: "customer" | "team";
  },
) {
  const name = input.actorName ?? (await actorLabel(admin, input.actorId));
  await admin.from("escalation_events").insert({
    escalation_id: input.escalationId,
    project_id: input.projectId,
    action: input.action,
    note: input.note ?? null,
    actor_id: input.actorId,
    actor_name: name,
    actor_side: input.actorSide,
  });
}

/** Stores one uploaded file and registers it against the escalation. */
export async function storeEscalationFile(
  admin: DbClient,
  input: {
    escalationId: string;
    userId: string;
    file: { base64: string; contentType: string; fileName?: string | undefined };
  },
) {
  const ext = extensionFor(input.file.contentType, input.file.fileName);
  const path = `${input.escalationId}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.${ext}`;
  const bytes = decodeBase64(input.file.base64);
  const { error } = await admin.storage
    .from(ESCALATION_BUCKET)
    .upload(path, bytes, { contentType: input.file.contentType, upsert: false });
  if (error) throw new Error(error.message);

  await admin.from("escalation_attachments").insert({
    escalation_id: input.escalationId,
    file_name: input.file.fileName || `attachment.${ext}`,
    storage_path: path,
    content_type: input.file.contentType,
    size_bytes: bytes.byteLength,
    uploaded_by: input.userId,
  });

  return { path, name: input.file.fileName || `attachment.${ext}` };
}
