import { z } from "zod";
import { employeePhoneSchema } from "./employee-contact";
import { toNumber } from "@/lib/checked";

export const vendorAccountSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  email: z.string().trim().email(),
  password: z.string().min(6),
  phone: employeePhoneSchema("Vendor"),
  address: z.string().trim().min(3).max(500),
  pincode: z.string().trim().regex(/^\d{6}$/, "Enter a valid 6-digit pincode"),
});
export const vendorBidSchema = z.object({
  projectId: z.string().uuid(),
  rates: z.array(z.number().finite().positive().max(100000000)).min(1),
});
export interface VendorItem { index: number; name: string; description: string | null; quantity: number | null; unit: string | null }
export interface VendorOpportunity {
  projectId: string; quotationId: string; projectName: string; customerName: string;
  pincode: string; selected: boolean | null; items: VendorItem[];
  bid: { rates: number[]; total: number; submitted_at: string } | null;
}
// Strip unknown fields at the RPC boundary, including customer prices/totals.
export const vendorOpportunitySchema = z.object({
  projectId: z.string().uuid(), quotationId: z.string().uuid(),
  projectName: z.string(), customerName: z.string(), pincode: z.string(),
  selected: z.boolean().nullable(),
  items: z.array(z.object({
    index: z.number().int().nonnegative(), name: z.string(),
    description: z.string().nullable(), quantity: z.number().nullable(), unit: z.string().nullable(),
  })),
  bid: z.object({ rates: z.array(z.number()), total: z.number(), submitted_at: z.string() }).nullable(),
});
export function vendorTotal(items: VendorItem[], rates: number[]) {
  return items.reduce((sum, item, i) => sum + Math.round((rates[i] || 0) * toNumber(item.quantity ?? 1) * 100) / 100, 0);
}