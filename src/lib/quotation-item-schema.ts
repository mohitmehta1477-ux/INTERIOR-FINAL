import { z } from "zod";

/** One line of a quotation, as the forms send it. */
export const itemSchema = z.object({
  service_id: z.string().uuid().nullable(),
  name: z.string().min(1),
  amount: z.number().min(0),
  rate: z.number().min(0).optional(),
  description: z.string().max(600).nullable().optional(),
  quantity: z.number().min(0).optional(),
  unit: z.string().max(30).optional(),
  kind: z.enum(["service", "manual"]).optional(),
});
