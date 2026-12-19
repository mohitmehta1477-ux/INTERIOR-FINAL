import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  budgetValueOf,
  REQUIREMENT_TO_PROJECT_TYPE,
} from "@/lib/enquiry-options";
import { toText } from "@/lib/checked";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

const fileSchema = z
  .object({
    name: z.string().max(200),
    type: z.string().max(100),
    // base64 (no data: prefix) — 10 MB binary ≈ 14 MB base64
    data: z.string().max(15_000_000),
  })
  .nullable()
  .optional();

const enquirySchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s()]{7,20}$/, "Invalid phone number"),
  email: z.string().trim().email().max(255),
  property_type: z.string().trim().min(1).max(60),
  bhk: z.string().trim().max(30).optional().default(""),
  carpet_area: z.string().trim().max(30).optional().default(""),
  requirement: z.string().trim().min(1).max(400),
  budget_range: z.string().trim().min(1).max(60),
  pincode: z.string().trim().regex(/^[0-9]{6}$/, "Pincode must be 6 digits"),
  address: z.string().trim().max(300).optional().default(""),
  city: z.string().trim().max(100).optional().default(""),
  state: z.string().trim().max(100).optional().default(""),
  heard_from: z.string().trim().min(1).max(100),
  message: z.string().trim().max(1000).optional().default(""),
  company_website: z.string().max(200).optional().default(""),
  layout: fileSchema,
  picture: fileSchema,
});

export type EnquiryInput = z.infer<typeof enquirySchema>;


export const submitEnquiry = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => enquirySchema.parse(input))
  .handler(async ({ data }) => {
    // Honeypot: bots fill this hidden field. Pretend success, store nothing.
    if (data.company_website) return { leadCode: "LEAD-00000", emailSent: false };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Duplicate handling: duplicates are allowed. The new lead simply goes to
    // the sales person who already owns the earliest matching lead.
    const digits = data.phone.replace(/\D/g, "");
    const phoneTail = digits.slice(-10);
    const { data: dupEmail } = await supabaseAdmin
      .from("leads")
      .select("assigned_to, created_at")
      .ilike("email", data.email)
      .order("created_at", { ascending: true })
      .limit(1);
    const { data: dupPhone } = phoneTail
      ? await supabaseAdmin
          .from("leads")
          .select("assigned_to, created_at")
          .ilike("phone", `%${phoneTail}%`)
          .order("created_at", { ascending: true })
          .limit(1)
      : { data: null };
    const duplicateOwner =
      [...(dupEmail ?? []), ...(dupPhone ?? [])]
        .filter((row) => row.assigned_to)
        .toSorted(
          (a, b) =>
            new Date(a.created_at).getTime() -
            new Date(b.created_at).getTime(),
        )[0]?.assigned_to ?? null;



    // Owner: first super admin, else first profile.
    const { data: admins } = await supabaseAdmin
      .from("user_roles")
      .select("user_id")
      .eq("role", "super_admin")
      .limit(1);
    let ownerId = admins?.[0]?.user_id ?? null;
    if (!ownerId) {
      const { data: anyProfile } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .limit(1);
      ownerId = anyProfile?.[0]?.id ?? null;
    }
    if (!ownerId) throw new Error("No CRM user available to receive enquiries.");

    // Round-robin: distribute new enquiries evenly across active sales executives.
    // Pick the executive with the fewest leads; tie-break on oldest last assignment.
    // Duplicates skip this and stay with the original lead's sales person.
    let assignedTo = duplicateOwner ?? ownerId;
    const { data: execRoles } = duplicateOwner
      ? { data: [] }
      : await supabaseAdmin
          .from("user_roles")
          .select("user_id")
          .eq("role", "sales_executive");
    const execIds = (execRoles ?? []).map((r) => r.user_id);
    if (execIds.length > 0) {

      const { data: activeProfiles } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .in("id", execIds)
        .eq("is_active", true);
      const candidates = (activeProfiles ?? []).map((p) => p.id);
      if (candidates.length > 0) {
        const { data: existing } = await supabaseAdmin
          .from("leads")
          .select("assigned_to, created_at")
          .in("assigned_to", candidates)
          .order("created_at", { ascending: false })
          .limit(2000);
        const counts = new Map<string, number>(candidates.map((id) => [id, 0]));
        const lastAt = new Map<string, number>();
        for (const row of existing ?? []) {
          const id = row.assigned_to;
          counts.set(id, (counts.get(id) ?? 0) + 1);
          const t = new Date(row.created_at).getTime();
          if (!lastAt.has(id) || t > (lastAt.get(id) ?? 0)) lastAt.set(id, t);
        }
        candidates.sort((a, b) => {
          const diff = (counts.get(a) ?? 0) - (counts.get(b) ?? 0);
          if (diff !== 0) return diff;
          return (lastAt.get(a) ?? 0) - (lastAt.get(b) ?? 0);
        });
        assignedTo = candidates[0] ?? ownerId;
      }
    }


    const stamp = Date.now();
    const upload = async (
      file: { name: string; type: string; data: string } | null | undefined,
      kind: string,
    ): Promise<string | null> => {
      if (!file) return null;
      const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
      if (bytes.byteLength > MAX_FILE_BYTES) throw new Error("File larger than 10 MB");
      const ext = (file.name.split(".").pop() ?? "bin").toLowerCase().slice(0, 8);
      const path = `${stamp}-${kind}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await supabaseAdmin.storage
        .from("enquiry-uploads")
        .upload(path, bytes, { contentType: file.type || "application/octet-stream" });
      if (error) throw new Error(error.message);
      return path;
    };

    const layoutPath = await upload(data.layout, "layout");
    const picturePath = await upload(data.picture, "picture");

    const notes = [
      data.budget_range ? `Budget range: ${data.budget_range}` : "",
      data.carpet_area ? `Total carpet area: ${data.carpet_area} sq ft` : "",
      data.message,
    ]
      .filter(Boolean)
      .join("\n\n");

    const insert = {
      user_id: assignedTo,
      assigned_to: assignedTo,
      created_by: ownerId,

      name: data.name,
      phone: data.phone,
      email: data.email,
      city: data.city || null,
      project_type: REQUIREMENT_TO_PROJECT_TYPE[data.requirement] ?? "other",
      area_sqft: Number(data.carpet_area) > 0 ? Number(data.carpet_area) : null,
      budget: budgetValueOf(data.budget_range),
      status: "new",
      source: data.heard_from || "Website enquiry form",
      notes: notes || null,
      property_type: data.property_type,
      bhk: data.bhk || null,
      requirement: data.requirement || null,

      pincode: data.pincode,
      address: data.address || null,
      state: data.state || null,
      heard_from: data.heard_from || null,
      layout_url: layoutPath,
      picture_url: picturePath,
    };

    const { data: lead, error } = await supabaseAdmin
      .from("leads")
      .insert(insert)
      .select("id, lead_code, name")
      .single();
    if (error) {
      if (error.message.includes("leads_unique_email_idx"))
        throw new Error("This email has already been submitted. Duplicate enquiry not allowed.");
      if (error.message.includes("leads_unique_phone_idx"))
        throw new Error("This phone number has already been submitted. Duplicate enquiry not allowed.");
      throw new Error(error.message);
    }


    const leadCode =
      (lead as { lead_code?: string | null }).lead_code ??
      `IHE-${toText(lead.id).slice(0, 8).toUpperCase()}`;

    let emailSent = false;
    try {
      const { sendEnquiryConfirmation } = await import("./enquiry-email.server");
      emailSent = await sendEnquiryConfirmation({
        to: data.email,
        name: data.name,
        leadCode,
      });
    } catch (e) {
      console.error("Enquiry confirmation email failed", e);
    }

    return { leadCode, emailSent };
  });

