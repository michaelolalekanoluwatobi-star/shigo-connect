// Shigo Professional: private verification documents. Two jobs only:
//  1. "view": a reviewer asks for a 60-second link to ONE document. The reviewer's permission is checked and the view is written to the audit log.
//  2. "purge": the daily retention job (called by the database with a shared secret) deletes expired document files.
// Documents are never public and there is no list or download-all action.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || SERVICE;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-push-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const token = (req: Request) => (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "bad request" }, 400);
  try {
    const body = await req.json().catch(() => ({}));

    if (body.action === "purge") {   // called by the daily database job, never by a browser
      const { data: cfg } = await db.from("push_config").select("secret").eq("id", 1).maybeSingle();
      if (!cfg?.secret || req.headers.get("x-push-secret") !== cfg.secret) return json({ error: "forbidden" }, 403);
      const { data: due } = await db.rpc("pro_docs_due");
      const ids = (due ?? []).map((r: { id: string }) => r.id);
      if (ids.length) await db.from("pro_documents").delete().in("id", ids);   // a database trigger queues each file for removal
      const { data: trash } = await db.from("pro_doc_trash").select("path").limit(500);
      const paths = (trash ?? []).map((r: { path: string }) => r.path);
      if (paths.length) {
        const r = await db.storage.from("pro-docs").remove(paths);
        if (!r.error) await db.from("pro_doc_trash").delete().in("path", paths);
      }
      return json({ expired_rows: ids.length, files_removed: paths.length });
    }

    if (body.action === "view") {
      const t = token(req);
      if (!t) return json({ error: "Please sign in." }, 401);
      const { data: u } = await db.auth.getUser(t);
      if (!u?.user) return json({ error: "Please sign in." }, 401);
      // permission check as the signed-in user (same has_perm() the admin panel uses)
      const asUser = createClient(URL_, ANON, { global: { headers: { Authorization: "Bearer " + t } }, auth: { persistSession: false } });
      const { data: ok } = await asUser.rpc("has_perm", { p_perm: "pro.review" });
      if (ok !== true) return json({ error: "Not allowed." }, 403);
      const { data: d } = await db.from("pro_documents").select("id,user_id,path,kind").eq("id", String(body.document_id ?? "")).maybeSingle();
      if (!d) return json({ error: "Document not found." }, 404);
      const s = await db.storage.from("pro-docs").createSignedUrl(d.path, 60);
      if (s.error || !s.data?.signedUrl) return json({ error: "Couldn’t open the document." }, 500);
      await db.from("moderation_log").insert({ admin_id: u.user.id, target_id: d.user_id, action: "pro_doc_view", reason: d.kind, details: { document_id: d.id } });
      return json({ url: s.data.signedUrl, expires_in: 60 });
    }
    return json({ error: "bad request" }, 400);
  } catch (e) {
    console.log("pro-docs error", String((e as Error)?.message ?? e));
    return json({ error: "Something went wrong." }, 500);
  }
});
