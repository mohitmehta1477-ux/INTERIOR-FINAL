import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { socialDepartment } from "./social-access.mjs";
import { socialNotify, socialSqlDate } from "./social.mjs";
import { withTransaction } from "./transaction.mjs";
import { GRAPH, metaCategory, platformCall } from "./social-platforms.mjs";
import { decryptCredentials } from "./social-credentials.mjs";
const deny = () => {
  throw Error("permission-denied");
};
const numeric = (s) => typeof s === "string" && /^\d{1,80}$/.test(s);
const digest = (s) => createHash("sha256").update(s).digest("hex");
async function auth(pool, network, id, env) {
  if (network === "whatsapp") return id === env.WHATSAPP_PHONE_ID ? env.WHATSAPP_TOKEN : null;
  const [[row]] = await pool.execute(
    "SELECT encrypted_credentials FROM hostinger_social_accounts WHERE platform=? AND account_id=? UNION ALL SELECT encrypted_credentials FROM ihe_channels WHERE platform=? AND account_id=?",
    [network, id, network, id],
  );
  return row ? decryptCredentials(row.encrypted_credentials).accessToken : null;
}
const fail = () => new Response("Unavailable", { status: 403 });
export async function receive(pool, req, env) {
  if (!env.SOCIAL_WEBHOOK_SECRET || !env.SOCIAL_WEBHOOK_VERIFY_TOKEN) return fail();
  if (req.method === "GET") {
    const p = new URL(req.url).searchParams;
    if (
      p.get("hub.mode") !== "subscribe" ||
      p.get("hub.verify_token") !== env.SOCIAL_WEBHOOK_VERIFY_TOKEN ||
      !/^\d+$/.test(p.get("hub.challenge") ?? "")
    )
      return fail();
    return new Response(p.get("hub.challenge"));
  }
  if (req.method !== "POST" || !req.body) return fail();
  const chunks = [];
  let size = 0;
  for await (const chunk of req.body) {
    size += chunk.length;
    if (size > 1048576) return fail();
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks);
  const sig = req.headers.get("x-hub-signature-256") ?? "";
  if (
    !/^sha256=[a-f0-9]{64}$/.test(sig) ||
    !timingSafeEqual(
      createHmac("sha256", env.SOCIAL_WEBHOOK_SECRET).update(raw).digest(),
      Buffer.from(sig.slice(7), "hex"),
    )
  )
    return fail();
  let body;
  try {
    body = JSON.parse(raw.toString());
  } catch {
    return fail();
  }
  const network =
    body?.object === "page"
      ? "facebook"
      : body?.object === "instagram"
        ? "instagram"
        : body?.object === "whatsapp_business_account"
          ? "whatsapp"
          : null;
  if (!network) return fail();
  async function save(to, from, mid, text, time) {
    if (
      !numeric(to) ||
      !numeric(from) ||
      from === to ||
      !mid ||
      typeof text !== "string" ||
      !text.trim() ||
      !Number.isFinite(time) ||
      time > Date.now() + 30000 ||
      time < Date.now() - 7 * 86400000
    )
      return;
    if (!(await auth(pool, network, to, env))) return;
    const sent = socialSqlDate(time),
      id = digest(JSON.stringify([network, to, mid]));
    await withTransaction(pool, async (c) => {
      await c.execute(
        "INSERT INTO ihe_threads(id,network,destination,peer,inbound) VALUES(UUID(),?,?,?,?) ON DUPLICATE KEY UPDATE id=id",
        [network, to, from, sent],
      );
      const [[t]] = await c.execute(
        "SELECT id FROM ihe_threads WHERE network=? AND destination=? AND peer=? FOR UPDATE",
        [network, to, from],
      );
      const [r] = await c.execute(
        "INSERT IGNORE INTO ihe_messages(id,thread_id,body,sent,state) VALUES(?,?,?,?,'received')",
        [id, t.id, text.slice(0, 4000), sent],
      );
      if (r.affectedRows)
        await c.execute("UPDATE ihe_threads SET inbound=GREATEST(inbound,?) WHERE id=?", [sent, t.id]);
    });
  }
  for (const entry of body.entry ?? []) {
    if (network === "whatsapp") {
      for (const { value } of entry.changes ?? [])
        for (const m of value.messages ?? [])
          await save(value.metadata?.phone_number_id, m.from, m.id, m.text?.body, Number(m.timestamp) * 1000);
    } else
      for (const m of entry.messaging ?? [])
        if (!m.message?.is_echo && entry.id === m.recipient?.id)
          await save(entry.id, m.sender?.id, m.message?.mid, m.message?.text, Number(m.timestamp));
  }
  return new Response("OK");
}
export async function remindInbox(pool) {
  const [items] = await pool.execute(
    "SELECT id FROM ihe_threads WHERE inbound<UTC_TIMESTAMP()-INTERVAL 30 MINUTE AND (answered IS NULL OR answered<inbound) AND (alerted IS NULL OR alerted<inbound) LIMIT 50",
  );
  if (!items.length) return;
  const team = await socialDepartment(pool);
  for (const item of items)
    await withTransaction(pool, async (c) => {
      const [[r]] = await c.execute(
        "SELECT * FROM ihe_threads WHERE id=? AND (answered IS NULL OR answered<inbound) AND (alerted IS NULL OR alerted<inbound) AND inbound<UTC_TIMESTAMP()-INTERVAL 30 MINUTE FOR UPDATE",
        [item.id],
      );
      if (!r) return;
      const who = r.owner_id || team?.head_id;
      if (!who) return;
      await socialNotify(c, who, "Unanswered " + r.network + " message", "Check the team inbox in Social Media.");
      await c.execute("UPDATE ihe_threads SET alerted=UTC_TIMESTAMP() WHERE id=?", [r.id]);
    });
}
export async function inbox(pool, a, d, f) {
  const scope = [a.id, ...(a.reports ?? [])];
  const test = a.head ? "1" : "owner_id IN (" + scope.map(() => "?").join(",") + ")";
  if (d.op === "threads") {
    const [items] = await pool.execute(
      "SELECT id,network,destination,RIGHT(peer,4) ending,owner_id owner,inbound,IF(answered IS NULL OR answered<inbound,1,0) waiting FROM ihe_threads WHERE " +
        test +
        " ORDER BY waiting DESC,inbound DESC LIMIT 150",
      a.head ? [] : scope,
    );
    return { items };
  }
  const result = await withTransaction(pool, async (c) => {
    const [[t]] = await c.execute(
      "SELECT *,inbound>UTC_TIMESTAMP()-INTERVAL 24 HOUR recent FROM ihe_threads WHERE id=? AND " +
        test +
        " FOR UPDATE",
      [d.id, ...(a.head ? [] : scope)],
    );
    if (!t) deny();
    if (d.op === "history")
      return {
        items: (
          await c.execute(
            "SELECT id,body,sent,state FROM ihe_messages WHERE thread_id=? ORDER BY sent DESC LIMIT 100",
            [d.id],
          )
        )[0].toReversed(),
      };
    if (d.op === "assign") {
      if (
        !a.head ||
        !(
          await c.execute(
            "SELECT id FROM profiles WHERE id=? AND department_id=? AND is_active=1 AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=? AND role IN ('team_member','team_head'))",
            [d.owner, a.departmentId, d.owner],
          )
        )[0].length
      )
        deny();
      await c.execute("UPDATE ihe_threads SET owner_id=? WHERE id=?", [d.owner, d.id]);
      await socialNotify(c, d.owner, "Inbox assigned", t.network + " · Open Social Media");
      return { ok: true };
    }
    if (!t.recent) return { problem: "The 24-hour text reply window has ended." };
    const token = await auth(c, t.network, t.destination, process.env);
    if (!token) return { problem: "Reconnect this account." };
    const id = digest(JSON.stringify([t.id, t.inbound, d.text]));
    const [r] = await c.execute("INSERT IGNORE INTO ihe_messages VALUES(?,?,?,UTC_TIMESTAMP(6),?,'check')", [
      id,
      d.id,
      d.text,
      a.id,
    ]);
    return r.affectedRows ? { id, t, token } : { problem: "Reply already attempted. Check the conversation." };
  });
  if (!result.token) return result;
  const { id, t, token } = result,
    wa = t.network === "whatsapp";
  const payload = wa
    ? { messaging_product: "whatsapp", to: t.peer, type: "text", text: { body: d.text } }
    : {
        recipient: { id: t.peer },
        message: { text: d.text },
        ...(t.network === "facebook" ? { messaging_type: "RESPONSE" } : {}),
      };
  try {
    const body = await platformCall(
      f,
      GRAPH + "/" + t.destination + "/messages",
      {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify(payload),
      },
      metaCategory,
      true,
    );
    if (!(wa ? body.messages?.[0]?.id : body.message_id)) throw Error("unconfirmed");
    await withTransaction(pool, async (c) => {
      await c.execute("UPDATE ihe_messages SET state='accepted' WHERE id=?", [id]);
      await c.execute(
        "UPDATE ihe_threads SET answered=GREATEST(COALESCE(answered,inbound),?) WHERE id=? AND inbound=?",
        [t.inbound, t.id, t.inbound],
      );
    });
    return { ok: true };
  } catch {
    return { problem: "Delivery unconfirmed. Check the platform before another reply." };
  }
}
