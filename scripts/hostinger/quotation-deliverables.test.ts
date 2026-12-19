import { test, expect } from "vitest";
import { publicQuotationDocument, quotationDeliverables } from "../../deploy/hostinger/mysql/quotation-delivery.mjs";
const fake = { query: async () => [[{ id: "s1", name: "Interior Designing Only" }]], execute: async () => [[]] };
test("deliverables resolve from the linked service", async () => {
  expect(await quotationDeliverables(fake, JSON.stringify([{ service_id: "s1", name: "Area" }, { service_id: null, name: "2D" }]))).toContain("Furniture layout");
  expect(await quotationDeliverables({ ...fake, query: async () => [[{ id: "s1", name: "Construction Drawings" }]] }, [{ service_id: "s1", name: "x" }])).toEqual(["Foundation drawing","Column drawing","Beam drawing","Slab drawing"]);
});

test("legacy interior rows use the originating lead's selected service", async () => {
  const legacy = {
    query: async () => [[]],
    execute: async (sql: string) => sql.includes("FROM leads")
      ? [[{ requirement: "Interior Designing Only" }]]
      : [[]],
  };
  const items = ["3D", "2D", "Front Elevation"].map((name) => ({ service_id: null, name }));
  expect(await quotationDeliverables(legacy, items, { leadId: "legacy-lead" })).toEqual([
    "Furniture layout",
    "Switch board drawing",
    "Light placement drawing",
    "False ceiling drawing",
    "3D models",
    "Looping drawings",
    "Working detail drawings",
    "Front elevation",
  ]);
});

test("the existing customer document includes deliverables for legacy interior items", async () => {
  const raw = {
    lead_id: "legacy-lead",
    purpose: null,
    status: "approved",
    superseded_at: null,
    valid_until: new Date(Date.now() + 60_000).toISOString(),
    items: JSON.stringify(["3D", "2D", "Front Elevation"].map((name) => ({ service_id: null, name, amount: 46879 }))),
    payment_schedule: "[]",
    gst_enabled: 1,
  };
  const pool = {
    execute: async (sql: string) => {
      if (sql.includes("FROM quotations")) return [[raw]];
      if (sql.includes("FROM leads")) return [[{ requirement: "Interior Designing Only" }]];
      return [[]];
    },
    query: async () => [[]],
  };
  const doc = await publicQuotationDocument(pool, { token: "a".repeat(48) });
  expect(doc.deliverables).toContain("Furniture layout");
  expect(doc.deliverables).toContain("Working detail drawings");
  expect(doc.deliverables).toContain("Front elevation");
});
