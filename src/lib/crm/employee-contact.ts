import { z } from "zod";
import { isValidEmployeePhone, normalizeEmployeePhone } from "./phone-validation.mjs";

export const employeePhoneSchema = (label: string) =>
  z.string()
    .transform(normalizeEmployeePhone)
    .refine(isValidEmployeePhone, `Valid ${label.toLowerCase()} number is required (10–13 digits)`);

export const employeeContactSchema = z.object({
  phone: employeePhoneSchema("Professional"),
  personalPhone: employeePhoneSchema("Personal"),
});