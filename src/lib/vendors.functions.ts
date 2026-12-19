import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { vendorAccountSchema, vendorBidSchema, vendorOpportunitySchema, type VendorItem } from "@/lib/crm/vendor";
import { numberOrNull, recordsOf, textOr, textOrNull } from "@/lib/checked";

export const listVendors = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data: allowed, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "super_admin" });
  if (roleError || !allowed) throw new Error("Only Super Admin can manage vendors.");
  const { data, error } = await context.supabase.from("vendors").select("*").order("name");
  if (error) throw new Error(error.message);
  return data ?? [];
});

export const createVendorAccount = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => vendorAccountSchema.parse(input)).handler(async ({ data, context }) => {
    const { data: allowed, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "super_admin" });
    if (roleError || !allowed) throw new Error("Only Super Admin can onboard vendors.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({ email: data.email, password: data.password, email_confirm: true, user_metadata: { full_name: data.fullName } });
    if (error || !created.user) throw new Error(error?.message ?? "Could not create vendor login.");
    const id = created.user.id;
    try {
      const profile = await supabaseAdmin.from("profiles").update({ full_name: data.fullName, phone: data.phone, is_active: true, designation: "Vendor", department_id: null, designation_id: null }).eq("id", id).select("id").single();
      if (profile.error) throw profile.error;
      const removed = await supabaseAdmin.from("user_roles").delete().eq("user_id", id);
      if (removed.error) throw removed.error;
      const role = await supabaseAdmin.from("user_roles").insert({ user_id: id, role: "vendor" });
      if (role.error) throw role.error;
      const vendor = await supabaseAdmin.from("vendors").insert({ user_id: id, name: data.fullName, address: data.address, pincode: data.pincode, phone: data.phone });
      if (vendor.error) throw vendor.error;
    } catch {
      await supabaseAdmin.from("vendors").delete().eq("user_id", id);
      await supabaseAdmin.auth.admin.deleteUser(id);
      throw new Error("Vendor setup could not be completed. Please try again.");
    }
    return { userId: id };
  });

export const listVendorOpportunities = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data, error } = await context.supabase.rpc("vendor_opportunities");
  if (error) throw new Error(error.message);
  return z.array(vendorOpportunitySchema).parse(data ?? []);
});
export const submitVendorBid = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => vendorBidSchema.parse(input)).handler(async ({ data, context }) => {
    const { data: id, error } = await context.supabase.rpc("submit_vendor_bid", { _project: data.projectId, _rates: data.rates });
    if (error) throw new Error(error.message);
    return { id };
  });
const projectSchema = z.object({ projectId: z.string().uuid() });
export const listProjectVendorBids = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => projectSchema.parse(input)).handler(async ({ data, context }) => {
    const { data: head, error: headError } = await context.supabase.rpc("is_construction_head", { _user: context.userId, _project: data.projectId });
    const { data: admin, error: adminError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "super_admin" });
    if (headError || adminError) throw new Error("Could not verify vendor comparison access. Please try again.");
    if (!head && !admin) return { allowed: false, canSelect: false, selectedVendorId: null, items: [] as VendorItem[], bids: [] };
    const { data: project, error: pError } = await context.supabase.from("projects").select("quotation_id, selected_vendor_id").eq("id", data.projectId).single();
    if (pError) throw new Error(pError.message);
    // Only items are projected: customer rates are never returned to delivery users.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: quote, error: qError } = await supabaseAdmin.from("quotations").select("items").eq("id", project.quotation_id ?? "").maybeSingle();
    if (qError) throw new Error(qError.message);
    const items: VendorItem[] = recordsOf(quote?.items).map((item, index) => ({ index, name: textOr(item["name"], ""), description: textOrNull(item["description"]), quantity: numberOrNull(item["quantity"]), unit: textOrNull(item["unit"]) }));
    const { data: bids, error } = await context.supabase.from("vendor_bids").select("id, vendor_id, rates, total, submitted_at, vendors(name, address, pincode, phone)").eq("project_id", data.projectId).order("total");
    if (error) throw new Error(error.message);
    return { allowed: true, canSelect: head === true, selectedVendorId: project.selected_vendor_id, items, bids: bids ?? [] };
  });
export const selectProjectVendor = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => projectSchema.extend({ vendorId: z.string().uuid() }).parse(input)).handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("select_project_vendor", { _project: data.projectId, _vendor: data.vendorId });
    if (error) throw new Error(error.message);
    return { ok: true };
  });