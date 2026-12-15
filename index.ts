// Shigo Connect server function: sends push notifications and deletes accounts.
// Supabase injects SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY automatically. You do not paste any secret.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-push-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

// Deletes every file inside one person's folder of a bucket, page by page. Returns false if anything could not be removed.
async function removeFolder(bucket: string, folder: string): Promise<boolean> {
  try {
    for (let i = 0; i < 50; i++) {
      const { data, error } = await db.storage.from(bucket).list(folder, { limit: 1000 });
      if (error) return false;
      if (!data?.length) return true;
      const r = await db.storage.from(bucket).remove(data.map((x) => `${folder}/${x.name}`));
      if (r.error) return false;
    }
    return false;
  } catch (_e) { return false; }
}

// Push keys are created here, on first use, and stay in a table only this function can read.
async function cfg() {
  const read = async () => (await db.from("push_config").select("*").eq("id", 1).single()).data;
  let c = await read();
  if (!c.public_key) {
    const k = webpush.generateVAPIDKeys();
    await db.from("push_config").update({ public_key: k.publicKey, private_key: k.privateKey }).eq("id", 1).is("public_key", null);
    c = await read();
  }
  return c;
}
async function userFrom(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await db.auth.getUser(t);
  return data?.user ?? null;
}
async function pushTo(subs: any[], msg: Record<string, string>) {
  let sent = 0, failed = 0;
  await Promise.allSettled(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } }, JSON.stringify(msg), { TTL: 3600 });
      sent++;
    } catch (e) {
      failed++;
      if (e?.statusCode === 404 || e?.statusCode === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
    }
  }));
  return { sent, failed };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const c = await cfg();
    if (req.method === "GET") {
      return new URL(req.url).searchParams.get("action") === "key" ? json({ key: c.public_key }) : json({ error: "bad request" }, 400);
    }
    const body = await req.json().catch(() => ({}));
    webpush.setVapidDetails("https://shigo-connect.pages.dev", c.public_key, c.private_key);

    // A signed-in user tests their own device.
    if (body.action === "test") {
      const u = await userFrom(req);
      if (!u) return json({ error: "Please sign in." }, 401);
      const { data: subs } = await db.from("push_subscriptions").select("*").eq("user_id", u.id);
      const r = await pushTo(subs ?? [], { title: "Shigo Connect", body: "Notifications are working on this device.", tag: "test" });
      return json({ devices: (subs ?? []).length, ...r });
    }
    // A signed-in user deletes their own account. The founder account is protected.
    if (body.action === "delete-account") {
      const u = await userFrom(req);
      if (!u) return json({ error: "Please sign in." }, 401);
      const { data: f } = await db.from("platform_founder").select("user_id").maybeSingle();
      if (f?.user_id === u.id) return json({ error: "The founder account cannot be deleted here." }, 403);
      // Remove this person's own files (profile and group pictures, Feed pictures, Status pictures and videos).
      // A storage hiccup never blocks the deletion itself; it is reported so nothing is hidden.
      let cleanup = "complete";
      for (const bucket of ["avatars", "feed-media", "status-media"]) {
        if (!(await removeFolder(bucket, u.id))) cleanup = "partial";
      }
      const { error } = await db.auth.admin.deleteUser(u.id);
      return error ? json({ error: error.message }, 500) : json({ ok: true, cleanup });
    }

    // Everything below comes from the database trigger and needs the shared secret.
    if (req.headers.get("x-push-secret") !== c.secret) return json({ error: "forbidden" }, 403);
    const t = body.type, p = body.payload ?? {};
    if (t === "purge") {
      const { data: rows } = await db.from("media_trash").select("path").limit(200);
      const paths = (rows ?? []).map((r) => r.path);
      if (paths.length) { await db.storage.from("chat-media").remove(paths); await db.from("media_trash").delete().in("path", paths); }
      return json({ purged: paths.length });
    }
    let msg: Record<string, string> | null = null;
    if (t === "message") {
      const { data: s } = await db.from("profiles").select("full_name").eq("id", p.sender_id).maybeSingle();
      const { data: m } = await db.from("messages").select("body,deleted_at").eq("id", p.message_id).maybeSingle();
      msg = { title: s?.full_name ?? "New message", body: String(m?.deleted_at ? "Message" : m?.body ?? "New message").slice(0, 140), tag: String(p.conversation_id ?? "chat") };
    } else if (t === "support") msg = { title: "Shigo Support", body: "You have a new support message.", tag: "support" };
    else if (t === "moderation") msg = { title: "Account notice", body: "Your account was updated. Open Shigo Connect for details.", tag: "account" };
    else if (t === "ceo") msg = { title: "Message from the CEO", body: String(body.title ?? "Open Shigo Connect to read it."), tag: "updates" };
    else if (t === "update") msg = { title: "Shigo Update", body: String(body.title ?? ""), tag: "updates" };
    if (!msg) return json({ ok: true, skipped: true });
    let q = db.from("push_subscriptions").select("*");
    if (body.user_id) q = q.eq("user_id", body.user_id);
    if (body.exclude) q = q.neq("user_id", body.exclude);
    const { data: subs } = await q;
    return json(await pushTo(subs ?? [], msg));
  } catch (e) {
    return json({ error: String(e?.message ?? e) }, 500);
  }
});
