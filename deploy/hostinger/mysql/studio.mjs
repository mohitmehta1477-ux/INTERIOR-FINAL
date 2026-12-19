import { z } from "zod";
import { socialScope, socialVisible, socialTask, socialPermissions, socialEvent } from "./social.mjs";
import { recycle } from "./studio-bin.mjs";
import { inbox } from "./studio-inbox.mjs";
import { accountRows } from "./ads-accounts.mjs";
import { adsAccount } from "./ads-connect.mjs";
import { metaPost } from "./ads-platforms.mjs";
import { credentials } from "./growth.mjs";
import { googleAccessToken, platformCall, googleCategory } from "./social-platforms.mjs";
import { socialFileSource, socialFileBlob } from "./social-media.mjs";
import { plan } from "./studio-plan.mjs";
const id = z.string().uuid(),
  digits = z.string().regex(/^\d{1,30}$/);
const operations = z.discriminatedUnion("op", [
  ...["threads", "bin", "health", "quality", "destinations"].map((op) => z.object({ op: z.literal(op) }).strict()),
  ...["history", "restore", "video"].map((op) => z.object({ op: z.literal(op), id }).strict()),
  z.object({ op: z.literal("purge"), id, confirm: z.literal("DELETE") }).strict(),
  z.object({ op: z.literal("assign"), id, owner: id }).strict(),
  z.object({ op: z.literal("send"), id, text: z.string().trim().min(1).max(1000) }).strict(),
  z.object({ op: z.literal("label"), id, rating: z.enum(["Genuine", "Invalid", "Duplicate", "Unreviewed"]) }).strict(),
  z.object({ op: z.literal("plan"), points: z.string().trim().min(3).max(700) }).strict(),
  z
    .object({
      op: z.literal("audience"),
      account: digits,
      source: digits,
      name: z.string().trim().min(2).max(80),
      type: z.enum(["website", "lookalike"]),
      consent: z.literal(true),
    })
    .strict(),
  z.object({ op: z.literal("benchmark"), channel: z.string().regex(/^UC[A-Za-z0-9_-]{22}$/) }).strict(),
  z
    .object({
      op: z.literal("thumbnail"),
      id,
      file: id,
      etag: z.string().min(1).max(200),
      confirm: z.literal("UPDATE"),
    })
    .strict(),
  z
    .object({
      op: z.literal("updateVideo"),
      id,
      etag: z.string().min(1).max(200),
      title: z.string().trim().min(1).max(100),
      description: z.string().max(5000),
      confirm: z.literal("UPDATE"),
    })
    .strict(),
]);
const deny = () => {
  throw Error("permission-denied");
};
async function health(pool) {
  const [rows] = await pool.execute(
    "SELECT a.platform network,COALESCE(c.account_name,a.account_id) account,c.token_expires_at expires,COALESCE(s.last_success_at,c.last_sync_at) synced,COALESCE(s.last_error,c.last_error) problem,c.needs_reconnect reconnect FROM hostinger_social_accounts a LEFT JOIN hostinger_social_connections c ON c.platform=a.platform LEFT JOIN hostinger_social_sync_state s ON s.platform=a.platform UNION ALL SELECT platform,account_name,expires_at,NULL,NULL,0 FROM ihe_channels",
  );
  for (const r of await accountRows(pool))
    rows.push({
      network: r.provider + " ads",
      account: r.account_name,
      expires: r.token_expires_at,
      synced: r.last_sync_at,
      problem: r.last_error,
      reconnect: r.needs_reconnect,
    });
  for (const network of ["facebook", "instagram", "youtube", "meta ads", "google ads"])
    if (!rows.some((r) => r.network === network)) rows.push({ network, account: "—", problem: "Connect account" });
  const [queue] = await pool.execute(
    "SELECT platform,status,COUNT(*) jobs,SUM(status='pending' AND run_at<UTC_TIMESTAMP()-INTERVAL 5 MINUTE) late FROM hostinger_social_publish_jobs WHERE status IN ('pending','failed','sending','needs_check') GROUP BY platform,status",
  );
  const [[worker]] = await pool.execute(
    "SELECT TIMESTAMPDIFF(MINUTE,stamp,UTC_TIMESTAMP()) age FROM ihe_growth_log WHERE kind='social-worker' AND ref='latest'",
  );
  return {
    queue,
    worker: worker?.age ?? null,
    items: rows.map((r) => ({
      network: r.network,
      account: r.account,
      expires: r.expires ?? null,
      synced: r.synced ?? null,
      action: r.reconnect
        ? "Reconnect"
        : r.problem ||
          (r.expires && Date.parse(String(r.expires).replace(" ", "T") + "Z") < Date.now() + 7 * 86400000
            ? "Check renewal"
            : "Test connection to verify"),
    })),
  };
}
async function business(pool, a, d) {
  const s = socialVisible(a);
  const base =
    " FROM hostinger_social_tasks t JOIN hostinger_ads_campaigns k ON k.task_id=t.id JOIN hostinger_ads_leads al ON al.campaign_id=k.id JOIN leads l ON l.id=al.lead_id LEFT JOIN ihe_quality q ON q.lead_ref=al.lead_id WHERE " +
    s.where;
  if (d.op === "label") {
    const [r] = await pool.execute(
      "INSERT INTO ihe_quality(lead_ref,rating,owner_id) SELECT al.lead_id,?,?" +
        base +
        " AND al.lead_id=? ON DUPLICATE KEY UPDATE rating=VALUES(rating),owner_id=VALUES(owner_id)",
      [d.rating, a.id, ...s.values, d.id],
    );
    if (!r.affectedRows) deny();
    return { ok: true };
  }
  const [items] = await pool.execute(
    "SELECT al.lead_id id,k.name campaign,l.status stage,COALESCE(q.rating,'Unreviewed') rating,al.created_at created,(SELECT COUNT(*) FROM projects p WHERE p.lead_id=l.id) projects,(SELECT COUNT(*) FROM projects p JOIN site_visit_requests v ON v.project_id=p.id WHERE p.lead_id=l.id AND v.used_at IS NOT NULL) visits" +
      base +
      " ORDER BY al.created_at DESC LIMIT 200",
    s.values,
  );
  return { items };
}
async function video(pool, a, d, f) {
  const t = await socialTask(pool, a, d.id);
  if (!socialPermissions(a, t).publisher) deny();
  const [[job]] = await pool.execute(
    "SELECT j.external_id,s.settings FROM hostinger_social_publish_jobs j JOIN ihe_post_settings s ON s.job_id=j.id WHERE j.task_id=? AND j.platform='youtube' AND j.status='published'",
    [t.id],
  );
  if (!job?.external_id) deny();
  const token = await googleAccessToken(f, await credentials(pool, "youtube", JSON.parse(job.settings).account));
  const headers = { authorization: "Bearer " + token },
    url = "https://www.googleapis.com/youtube/v3/videos?part=snippet";
  const r = (await platformCall(f, url + "&id=" + encodeURIComponent(job.external_id), { headers }, googleCategory))
    .items?.[0];
  if (!r?.snippet?.categoryId || r.id !== job.external_id || !r.etag) deny();
  const { title, description, categoryId, tags, defaultLanguage } = r.snippet;
  if (d.op === "video") {
    const [images] = await pool.execute(
      "SELECT id,name FROM hostinger_social_files WHERE task_id=? AND mime IN ('image/jpeg','image/png') LIMIT 60",
      [t.id],
    );
    return { title, description, etag: r.etag, images };
  }
  if (d.etag !== r.etag) return { problem: "Video changed. Reload before editing." };
  if (d.op === "thumbnail") {
    const file = await socialFileSource(pool, d.file, t.id);
    if (!file || !["image/jpeg", "image/png"].includes(file.mime) || file.size > 2097152)
      return { problem: "Choose a JPG or PNG under 2 MB from this task." };
    await socialEvent(pool, a, t.id, "thumbnail_request", file.name);
    const response = await platformCall(
      f,
      "https://www.googleapis.com/upload/youtube/v3/thumbnails/set?" +
        new URLSearchParams({ videoId: r.id, uploadType: "media" }),
      { method: "POST", headers: { ...headers, "content-type": file.mime }, body: await socialFileBlob(file) },
      googleCategory,
      true,
    );
    if (!response.items?.length) return { problem: "Check YouTube for the new thumbnail." };
    await socialEvent(pool, a, t.id, "thumbnail_set", file.name);
    return { ok: true };
  }
  await socialEvent(pool, a, t.id, "video_edit_request", "YouTube · " + r.id);
  const saved = await platformCall(
    f,
    url,
    {
      method: "PUT",
      headers: { ...headers, "content-type": "application/json", "if-match": '"' + r.etag.replaceAll('"', "") + '"' },
      body: JSON.stringify({
        id: r.id,
        snippet: { title: d.title, description: d.description, categoryId, tags, defaultLanguage },
      }),
    },
    googleCategory,
    true,
  );
  if (saved.id !== r.id) return { problem: "Unconfirmed. Check YouTube." };
  await socialEvent(pool, a, t.id, "video_edited", title + " → " + d.title);
  return { ok: true };
}
export async function studio({ pool, token, data, fetch: f }) {
  const a = await socialScope(pool, token),
    d = operations.parse(data);
  if (["bin", "restore", "purge"].includes(d.op)) return recycle(pool, a, d);
  if (["threads", "assign", "history", "send"].includes(d.op)) return inbox(pool, a, d, f);
  if (d.op === "plan") return plan(d.points, f);
  if (!a.manager) deny();
  if (d.op === "quality" || d.op === "label") return business(pool, a, d);
  if (d.op === "health") {
    if (!a.superAdmin) deny();
    return health(pool);
  }
  if (d.op === "destinations") {
    const s = socialVisible(a);
    const [items] = await pool.execute(
      "SELECT j.platform,JSON_UNQUOTE(JSON_EXTRACT(o.settings,'$.account')) destination,COUNT(*) published,MAX(j.finished_at) latest,SUM(p.views) views,COUNT(p.views) measured FROM hostinger_social_tasks t JOIN hostinger_social_publish_jobs j ON j.task_id=t.id JOIN ihe_post_settings o ON o.job_id=j.id LEFT JOIN hostinger_social_platform_posts p ON p.platform=j.platform AND p.external_id=j.external_id WHERE j.status='published' AND " +
        s.where +
        " GROUP BY j.platform,destination",
      s.values,
    );
    return { items };
  }
  try {
    if (d.op === "benchmark") {
      const [[main]] = await pool.execute("SELECT account_id FROM hostinger_social_accounts WHERE platform='youtube'");
      if (!main) return { problem: "Connect YouTube first." };
      const access = await googleAccessToken(f, await credentials(pool, "youtube", main.account_id));
      const result = await platformCall(
        f,
        "https://www.googleapis.com/youtube/v3/channels?" +
          new URLSearchParams({ part: "snippet,statistics", id: [main.account_id, d.channel].join(",") }),
        { headers: { authorization: "Bearer " + access } },
        googleCategory,
      );
      return {
        items: (result.items ?? []).map((x) => ({
          id: x.id,
          label: x.snippet.title,
          views: x.statistics.viewCount ?? null,
          subscribers: x.statistics.hiddenSubscriberCount ? null : (x.statistics.subscriberCount ?? null),
          videos: x.statistics.videoCount ?? null,
        })),
      };
    }
    if (d.op === "audience") {
      if (!a.head) deny();
      const acc = await adsAccount(pool, "meta", f, d.account);
      if (!acc) deny();
      const fields =
        d.type === "website"
          ? {
              subtype: "WEBSITE",
              rule: {
                inclusions: {
                  operator: "or",
                  rules: [
                    {
                      event_sources: [{ id: d.source, type: "pixel" }],
                      retention_seconds: 2592000,
                      filter: { operator: "and", filters: [{ field: "event", operator: "eq", value: "PageView" }] },
                    },
                  ],
                },
              },
            }
          : {
              subtype: "LOOKALIKE",
              origin_audience_id: d.source,
              lookalike_spec: { type: "similarity", country: "IN", ratio: 0.01 },
            };
      const result = await metaPost(f, "act_" + d.account + "/customaudiences", acc.token, { name: d.name, ...fields });
      if (!result.id) return { problem: "Check Meta before trying again." };
      await pool.execute(
        "INSERT INTO audit_logs(id,actor_id,entity_type,entity_id,action,new_value) VALUES(UUID(),?,'meta_audience',?,'create',?)",
        [a.id, d.account, String(result.id)],
      );
      return { created: String(result.id) };
    }
    return await video(pool, a, d, f);
  } catch (e) {
    if (!e.category) throw e;
    return { problem: e.posted === "unknown" ? "Check provider before retrying" : e.detail || e.category };
  }
}
