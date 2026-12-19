import { isFilledString } from "@/lib/checked";
/**
 * Nudges the sales person when a quotation has been sent for more than 48
 * hours and the customer has still not opened the link (viewed_at is null).
 * One nudge per quotation per day, so it is safe to run repeatedly.
 */
export async function runQuotationReminderScan(): Promise<{
  checked: number;
  nudged: number;
}> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin;
  const { notifyStaff } = await import("./notify.server");

  const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { data: quotes } = await admin
    .from("quotations")
    .select("id, quote_number, customer_name, created_by, sent_at, viewed_at, status")
    .eq("status", "sent")
    .is("viewed_at", null)
    .lt("sent_at", cutoff)
    .limit(300);

  const rows = (quotes ?? []).filter((q) => q.created_by);
  if (rows.length === 0) return { checked: 0, nudged: 0 };

  const ownerIds = [...new Set(rows.map((q) => q.created_by).filter(isFilledString))];
  const { data: owners } = await admin
    .from("profiles")
    .select("id, full_name, email")
    .in("id", ownerIds);
  const ownerById = new Map((owners ?? []).map((o) => [o.id, o]));

  const today = new Date().toISOString().slice(0, 10);
  const { data: sentToday } = await admin
    .from("notifications")
    .select("title")
    .gte("created_at", `${today}T00:00:00Z`)
    .limit(2000);
  const already = new Set((sentToday ?? []).map((n) => n.title));

  let nudged = 0;
  for (const q of rows) {
    const owner = q.created_by ? ownerById.get(q.created_by) : undefined;
    if (!owner) continue;
    const title = `Quotation ${q.quote_number} not opened yet`;
    if (already.has(title)) continue;

    const hours = Math.round((Date.now() - new Date(q.sent_at).getTime()) / 3600000);
    await admin.from("notifications").insert({
      user_id: owner.id,
      title,
      body: `${q.customer_name} has not opened the quotation in ${hours} hours. Please follow up.`,
      link: "/quotations",
      is_read: false,
    });
    already.add(title);

    if (owner.email) {
      await notifyStaff({
        to: owner.email,
        title,
        lines: [
          `${q.customer_name} has not opened quotation ${q.quote_number} for ${hours} hours.`,
          "Please call the customer, confirm they received the link and resend it if needed.",
        ],
        idempotencyKey: `quote-nudge-${q.id}-${today}`,
      });
    }
    nudged += 1;
  }

  return { checked: rows.length, nudged };
}
