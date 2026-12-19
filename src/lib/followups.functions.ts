import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const logSchema = z.object({
  leadId: z.string().uuid(),
  activityType: z.enum([
    "call",
    "whatsapp",
    "email",
    "meeting",
    "site_visit",
    "quotation",
    "follow_up",
    "note",
  ]),
  outcome: z.string().max(200).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  durationMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  nextFollowUp: z.string().nullable().optional(),
  /** Email the client about the newly scheduled follow-up date. */
  notifyClient: z.boolean().optional(),
});

/**
 * Records one follow-up entry (date, time, notes, user), updates the lead's
 * next follow-up date and — when asked — emails the client about it.
 */
export const logFollowUp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => logSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: lead, error: leadError } = await supabase
      .from("leads")
      .select("id, name, email, status, next_follow_up, assigned_to")
      .eq("id", data.leadId)
      .maybeSingle();
    if (leadError) throw new Error(leadError.message);
    if (!lead) throw new Error("Lead not found or not visible to you.");

    const now = new Date().toISOString();
    const { error: activityError } = await supabase.from("lead_activities").insert({
      lead_id: lead.id,
      user_id: userId,
      activity_type: data.activityType,
      outcome: data.outcome?.trim() || null,
      notes: data.notes?.trim() || null,
      duration_minutes: data.durationMinutes ?? null,
      scheduled_for: data.nextFollowUp ? `${data.nextFollowUp}T09:00:00Z` : null,
      completed_at: now,
    });
    if (activityError) throw new Error(activityError.message);

    const nextFollowUp = data.nextFollowUp || null;
    if (nextFollowUp !== (lead.next_follow_up ?? null)) {
      const { error: updateError } = await supabase
        .from("leads")
        .update({ next_follow_up: nextFollowUp })
        .eq("id", lead.id);
      if (updateError) throw new Error(updateError.message);
    }

    let emailed = false;
    if (data.notifyClient !== false && nextFollowUp && lead.email) {
      const { data: me } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", userId)
        .maybeSingle();
      try {
        const { sendFollowUpEmail } = await import("./followups.server");
        emailed = await sendFollowUpEmail({
          to: lead.email,
          name: lead.name,
          date: nextFollowUp,
          ownerName: me?.full_name || "Our team",
          note: data.outcome?.trim() || data.notes?.trim() || null,
        });
      } catch {
        emailed = false;
      }
    }

    // The person the lead is assigned to always gets a heads-up with the date.
    let ownerNotified = false;
    if (nextFollowUp && lead.assigned_to) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: owner } = await supabaseAdmin
        .from("profiles")
        .select("email, full_name")
        .eq("id", lead.assigned_to)
        .maybeSingle();
      if (owner?.email) {
        const { notifyStaff } = await import("./notify.server");
        const pretty = new Date(`${nextFollowUp}T00:00:00`).toLocaleDateString("en-IN", {
          dateStyle: "full",
        });
        ownerNotified = await notifyStaff({
          to: owner.email,
          title: `Follow-up ${pretty} — ${lead.name}`,
          lines: [
            `Next follow-up for ${lead.name} is set for ${pretty}.`,
            
            data.outcome?.trim() || data.notes?.trim() || "No note added.",
          ].filter(Boolean),
          idempotencyKey: `followup-${lead.id}-${nextFollowUp}`,
        });
      }
    }

    // No extra audit row here: the activity entry is the single timeline record
    // for this follow-up (the lead trigger already tracks the date change).
    return { ok: true, emailed, ownerNotified };
  });
