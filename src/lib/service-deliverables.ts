import { quotationService } from "./service-terms";

/** Fixed deliverables per service — shown automatically on every quotation. */
export const SERVICE_DELIVERABLES: Record<string, string[]> = {
  "Interior Designing Only": [
    "Furniture layout",
    "Switch board drawing",
    "Light placement drawing",
    "False ceiling drawing",
    "3D models",
    "Looping drawings",
    "Working detail drawings",
  ],
  "Construction Drawings": [
    "Foundation drawing",
    "Column drawing",
    "Beam drawing",
    "Slab drawing",
  ],
  "Site Supervision": [
    "Quality check of material in running work",
    "Process check of running work",
    "Coordination with vendor regarding work",
    "Selection finalisation",
  ],
  "Consultation Call": ["Consultation regarding the taken service over call / video call"],
};

export function deliverablesForItems(
  items: { service_id?: string | null; name?: string }[],
  serviceNames?: Record<string, string>,
  overrides?: Record<string, string[]>,
  selectedService?: string | null,
): string[] {
  const svc = quotationService(serviceNames ? { serviceNames } : {}, items) ?? selectedService;
  if (!svc) return [];
  const list = deliverablesFor(svc, overrides);
  return svc === "Interior Designing Only"
    ? interiorDeliverables(list, items.map((i) => i.name ?? ""))
    : list;
}

const is3d = (d: string) => /3d/i.test(d);

/**
 * Interior Designing Only: deliverables follow the ticked add-ons.
 * Nothing ticked -> no deliverables. Only 3D -> just 3D models.
 * 2D without 3D -> everything except 3D models.
 * Both -> full list. Only Front Elevation -> 3D models + working detail drawings.
 * Front Elevation alongside others adds its own line.
 */
export function interiorDeliverables(list: string[], picked: string[]): string[] {
  const has3d = picked.includes("3D");
  const has2d = picked.includes("2D");
  const hasFe = picked.includes("Front Elevation");
  if (!has3d && !has2d && !hasFe) return [];
  let out: string[] = [];
  if (has3d && has2d) out = [...list];
  else if (has3d) out = list.filter(is3d);
  else if (has2d) out = list.filter((d) => !is3d(d));
  else if (hasFe) out = list.filter((d) => is3d(d) || /working detail/i.test(d));
  if (hasFe && (has3d || has2d) && !out.some((d) => /front elevation/i.test(d)))
    out.push("Front elevation");
  return out;
}

/** Super-admin list from Settings when saved, else the fixed defaults. */
export function deliverablesFor(svc: string, overrides?: Record<string, string[]>): string[] {
  const own = overrides?.[svc];
  return own ? own : SERVICE_DELIVERABLES[svc] ?? [];
}
