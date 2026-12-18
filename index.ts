// Shigo Connect: gives a signed-in member the temporary links for chat photos and voice notes.
// It first checks that the person is really a member of the conversation the file belongs to, then asks storage for the links.
// Used by the app when the direct request is refused, so photos still show, and so the app can say exactly why a photo can't (no access, or the file is gone).
// Supabase injects SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY automatically. You do not paste any secret.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (step: string, e: unknown, status = 500) => {   // writes the exact reason to the function logs and returns it to the app
  const msg = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e);
  console.error("chat-media", step, msg);
  return json({ error: step + ": " + msg, step }, status);
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  try {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u, error: ue } = await db.auth.getUser(token);
  if (ue) console.error("chat-media", "sign-in check", ue.message);
  if (!u?.user) return json({ error: "Please sign in." }, 401);
  let body: { paths?: unknown };
  try { body = await req.json(); } catch (_e) { return json({ error: "Bad request." }, 400); }
  const paths = (Array.isArray(body.paths) ? body.paths : []).filter((p): p is string => typeof p === "string" && p.length > 0 && p.length < 200).slice(0, 60);
  if (!paths.length) return json({ items: [] });

  const cids = [...new Set(paths.map((p) => p.split("/")[0]).filter((c) => UUID.test(c)))];
  let member = new Set<string>();
  if (cids.length) {
    const { data, error } = await db.from("conversation_members").select("conversation_id").eq("user_id", u.user.id).in("conversation_id", cids);
    if (error) return fail("membership", error);
    member = new Set((data || []).map((m: { conversation_id: string }) => m.conversation_id));
  }
  const allowed = paths.filter((p) => member.has(p.split("/")[0]));
  const signed = allowed.length ? await db.storage.from("chat-media").createSignedUrls(allowed, 21600) : { data: [], error: null };
  if (signed.error) return fail("storage", signed.error);
  const by = new Map((signed.data || []).map((d: { path: string; signedUrl: string | null; error: string | null }) => [d.path, d]));
  const items = paths.map((p) => {
    if (!member.has(p.split("/")[0])) return { path: p, error: "not_member" };
    const d = by.get(p);
    return d?.signedUrl ? { path: p, url: d.signedUrl } : { path: p, error: "missing_file", detail: d?.error || "" };
  });
  return json({ items });
  } catch (e) { return fail("unexpected", e); }
});
