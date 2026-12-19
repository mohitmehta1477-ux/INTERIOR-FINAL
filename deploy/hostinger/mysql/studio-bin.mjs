import { randomUUID } from "node:crypto";
import { withTransaction } from "./transaction.mjs";
import { removeStored } from "./social-storage.mjs";
const tasks = [
  "hostinger_social_tasks",
  "hostinger_social_task_extras",
  "ihe_public_points",
  "hostinger_social_publish_jobs",
  "hostinger_social_publish_log",
  "hostinger_social_publication_text",
  "hostinger_social_post_analytics",
  "hostinger_social_publications",
  "hostinger_social_subtasks",
  "hostinger_social_time_entries",
  "hostinger_social_deadline_requests",
  "hostinger_social_files",
  "hostinger_social_task_types",
  "hostinger_social_events",
  "hostinger_ads_campaigns",
];
const files = ["hostinger_social_file_store", "hostinger_social_file_meta"];
const jobs = ["ihe_post_settings", "hostinger_social_publish_options", "hostinger_social_publish_formats"];
const ads = ["hostinger_ads_metrics", "hostinger_ads_budget_requests"];
const hr = { reviews: "performance_reviews", documents: "employee_documents", offers: "offer_letters" };
const allowed = new Set([
  ...tasks,
  ...files,
  ...jobs,
  ...ads,
  ...Object.values(hr),
  "hostinger_employee_document_files",
]);
export async function archive(c, kind, label, key, parent = null) {
  const id = randomUUID();
  await c.execute("INSERT INTO ihe_bin VALUES(?,?,?,?,TIMESTAMPADD(DAY,30,UTC_TIMESTAMP()))", [
    id,
    kind,
    label.slice(0, 220),
    parent,
  ]);
  async function save(table, column, value) {
    if (!allowed.has(table)) throw Error("permission-denied");
    const [rows] = await c.execute("SELECT * FROM " + table + " WHERE " + column + "=? FOR UPDATE", [value]);
    for (const row of rows) {
      for (const k of Object.keys(row)) if (Buffer.isBuffer(row[k])) row[k] = { base64: row[k].toString("base64") };
      await c.execute("INSERT INTO ihe_bin_rows(bin_id,source_name,payload) VALUES(?,?,?)", [
        id,
        table,
        JSON.stringify(row),
      ]);
    }
    return rows;
  }
  if (Object.hasOwn(hr, kind)) {
    await save(hr[kind], "id", key);
    if (kind === "documents") await save("hostinger_employee_document_files", "document_id", key);
  } else if (kind === "file") {
    if (!(await save("hostinger_social_files", "id", key)).length) throw Error("record-not-found");
    for (const name of files) await save(name, "file_id", key);
  } else {
    for (const table of tasks) {
      const rows = await save(table, table === tasks[0] ? "id" : "task_id", key);
      for (const r of rows) {
        if (table === "hostinger_social_files") for (const name of files) await save(name, "file_id", r.id);
        if (table === "hostinger_social_publish_jobs") for (const name of jobs) await save(name, "job_id", r.id);
        if (table === "hostinger_ads_campaigns") for (const name of ads) await save(name, "campaign_id", r.id);
      }
    }
  }
}
export async function recycle(pool, a, d) {
  if (!a.superAdmin) throw Error("permission-denied");
  if (d.op === "bin")
    return {
      items: (
        await pool.execute(
          "SELECT id,kind,label,expires FROM ihe_bin WHERE expires>UTC_TIMESTAMP() ORDER BY expires LIMIT 500",
        )
      )[0],
    };
  return withTransaction(pool, async (c) => {
    const [[b]] = await c.execute("SELECT * FROM ihe_bin WHERE id=? FOR UPDATE", [d.id]);
    if (!b) throw Error("record-not-found");
    if (d.op === "restore") {
      if (!(await c.execute("SELECT id FROM ihe_bin WHERE id=? AND expires>UTC_TIMESTAMP()", [d.id]))[0].length)
        throw Error("record-not-found");
      if (
        b.parent_id &&
        !(await c.execute("SELECT id FROM hostinger_social_tasks WHERE id=? FOR UPDATE", [b.parent_id]))[0].length
      )
        return { problem: "Restore the parent task first." };
      const [rows] = await c.execute("SELECT source_name,payload FROM ihe_bin_rows WHERE bin_id=? ORDER BY seq", [
        d.id,
      ]);
      for (const r of rows) {
        const table = r.source_name,
          row = JSON.parse(r.payload);
        const keys = Object.keys(row);
        if (!allowed.has(table) || keys.some((k) => !/^\w+$/.test(k))) throw Error("permission-denied");
        if (table === "hostinger_social_publish_jobs" && ["pending", "sending", "needs_check"].includes(row.status))
          throw Error("permission-denied");
        if (table === "hostinger_ads_campaigns" && row.external) {
          const x = JSON.parse(row.external),
            key = x.campaignId ?? x.campaign?.split("/").at(-1);
          if (x.accountId && key)
            await c.execute(
              "DELETE FROM hostinger_ads_exclusions WHERE provider=? AND account_id=? AND external_id=?",
              [row.provider, x.accountId, key],
            );
        }
        await c.execute(
          "INSERT INTO " + table + " (`" + keys.join("`,`") + "`) VALUES (" + keys.map(() => "?").join(",") + ")",
          keys.map((k) => (row[k]?.base64 !== undefined ? Buffer.from(row[k].base64, "base64") : row[k])),
        );
      }
      await c.execute("DELETE FROM ihe_bin_rows WHERE bin_id=?", [d.id]);
      await c.execute("DELETE FROM ihe_bin WHERE id=?", [d.id]);
    } else await c.execute("UPDATE ihe_bin SET expires=UTC_TIMESTAMP() WHERE id=?", [d.id]);
    await c.execute(
      "INSERT INTO audit_logs(id,actor_id,entity_type,entity_id,action,field_name) VALUES(UUID(),?,'recycle',?,?,?)",
      [a.id, d.id, d.op, b.kind],
    );
    return { ok: true };
  });
}
export async function cleanBin(pool) {
  const [rows] = await pool.execute("SELECT id FROM ihe_bin WHERE expires<=UTC_TIMESTAMP() LIMIT 10");
  for (const r of rows)
    await withTransaction(pool, async (c) => {
      if (
        !(await c.execute("SELECT id FROM ihe_bin WHERE id=? AND expires<=UTC_TIMESTAMP() FOR UPDATE", [r.id]))[0]
          .length
      )
        return;
      const [files] = await c.execute(
        "SELECT payload FROM ihe_bin_rows WHERE bin_id=? AND source_name='hostinger_social_file_store'",
        [r.id],
      );
      for (const file of files) {
        const key = JSON.parse(file.payload).storage_key;
        if (!(await c.execute("SELECT file_id FROM hostinger_social_file_store WHERE storage_key=?", [key]))[0].length)
          await removeStored(key);
      }
      await c.execute("DELETE FROM ihe_bin_rows WHERE bin_id=?", [r.id]);
      await c.execute("DELETE FROM ihe_bin WHERE id=?", [r.id]);
    });
}
