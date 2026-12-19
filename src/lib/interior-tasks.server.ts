import { quotationService } from "@/lib/service-terms";
import { type DbClient } from "@/lib/db-client";
import { quotationItemRefs } from "@/lib/json-shapes";

/** Standard Interior Designing Only workflow: [title, description, deliverable, days]. */
export const INTERIOR_TASKS: [string, string, string, number][] = [
  [
    "Client Brief",
    "Understand lifestyle, requirements, budget, style",
    "Client brief + requirement",
    2,
  ],
  [
    "Site Measurement",
    "Detailed site measurement & existing-condition documentation",
    "Measured drawing + site photos",
    2,
  ],
  [
    "Concept Design",
    "Develop overall design direction, theme, colour/material language",
    "Concept board + mood board",
    3,
  ],
  [
    "Space Planning",
    "Furniture planning, circulation, zoning, functionality",
    "Furniture layout + space planning options",
    4,
  ],
  [
    "Design Presentation",
    "Present initial concept to client",
    "2D plans + concept presentation",
    2,
  ],
  ["3D Design", "Develop room-wise 3D interiors", "3D views/renderings", 15],
  ["Client Revision", "Incorporate agreed design changes", "Revised 3D views", 7],
  [
    "Material & Colour Selection",
    "Finalise finishes, laminates, veneers, fabrics, tiles, etc.",
    "Material palette + finish schedule",
    4,
  ],
  ["Detailed Working Drawings", "Prepare execution-ready drawings", "Detailed drawing set", 15],
  [
    "Electrical & Lighting Design",
    "Plan switches, sockets, lights and circuits based on design",
    "Electrical layout + lighting layout",
    4,
  ],
  [
    "Ceiling Design",
    "Design false ceiling, levels, profiles and lighting",
    "RCP + ceiling details",
    3,
  ],
  [
    "Furniture/Joinery Details",
    "Detail wardrobes, kitchen, TV unit, beds, vanities, etc.",
    "Furniture detail drawings",
    10,
  ],
  [
    "Flooring & Wall Details",
    "Flooring patterns, wall treatments, elevations",
    "Flooring layout + wall elevations",
    4,
  ],
  [
    "Final Design Documentation",
    "Compile all approved drawings/specifications",
    "Final design drawing package",
    3,
  ],
  [
    "Design Handover",
    "Issue final approved drawings to client and execution team",
    "Final BOQ/specification/drawing set",
    1,
  ],
];

const addDays = (iso: string, n: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * For Interior Designing Only projects, creates the standard task list with
 * back-to-back dates starting from the project start date (upper end of each
 * duration range). Skips if the project already has tasks.
 */
export async function createInteriorTasks(
  admin: DbClient,
  projectId: string,
  items: unknown,
  startDate: string,
) {
  const list = quotationItemRefs(items);
  const { data: services } = await admin.from("services").select("id, name");
  const serviceNames: Record<string, string> = {};
  for (const s of services ?? []) serviceNames[s.id] = s.name;
  if (quotationService({ serviceNames }, list) !== "Interior Designing Only") return 0;

  const { count } = await admin
    .from("project_tasks")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId);
  if ((count ?? 0) > 0) return 0;

  let cursor = startDate;
  const rows = INTERIOR_TASKS.map(([title, description, deliverable, days], i) => {
    const start = cursor;
    const end = addDays(start, days - 1);
    cursor = addDays(end, 1);
    return {
      project_id: projectId,
      title,
      description,
      deliverable,
      sort_order: i + 1,
      start_date: start,
      due_date: end,
      status: "todo",
      dates_locked: false,
      created_by: null,
    };
  });
  const { error } = await admin.from("project_tasks").insert(rows);
  if (error) {
    console.error("[interior-tasks] create failed:", error.message);
    return 0;
  }
  return rows.length;
}
