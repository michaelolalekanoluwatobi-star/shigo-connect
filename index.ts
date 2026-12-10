// Shigo webhook router. Paystack allows ONE webhook address per mode, but Shigo now has two products (Verified and Professional).
// This function verifies the Paystack signature, works out which product an event belongs to, and forwards the ORIGINAL, untouched
// request to that product's own function, which checks the signature again. Anything it cannot place goes to the existing Verified
// function exactly as before, so current Shigo Verified subscribers are never affected.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SECRET = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
const WSECRET = Deno.env.get("PAYSTACK_WEBHOOK_SECRET") || SECRET;
const MODE = SECRET.startsWith("sk_live_") ? "live" : "test";
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const text = (s: string, status = 200) => new Response(s, { status, headers: { "Content-Type": "application/json" } });

async function hmacHex(key: string, msg: string, algo: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: algo }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEq(a: string, b: string) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function sigOk(raw: string, header: string) {
  const s = header.trim().toLowerCase().replace(/^sha(256|512)=/, "");
  const algo = s.length === 64 ? "SHA-256" : s.length === 128 ? "SHA-512" : "";
  if (!algo) return false;
  for (const key of new Set([WSECRET, SECRET].filter(Boolean))) if (safeEq(await hmacHex(key, raw, algo), s)) return true;
  return false;
}

// Which product does this event belong to? "has" looks a value up in one of our tables.
async function pickTarget(ev: any, has: (table: string, col: string, val: string) => Promise<boolean>): Promise<string> {
  const d = ev?.data ?? {}, ref = String(d.reference ?? "");
  if (ref.startsWith("pro_")) return "paystack-pro";
  if (ref.startsWith("sv_")) return "paystack";
  const plan = d.plan?.plan_code ?? d.plan_object?.plan_code ?? d.subscription?.plan?.plan_code ?? (typeof d.plan === "string" ? d.plan : null);
  if (plan) {
    if (await has("pro_plans", "code", plan)) return "paystack-pro";
    if (await has("sv_plans", "code", plan)) return "paystack";
  }
  const sub = d.subscription_code ?? d.subscription?.subscription_code;
  if (sub) {
    if (await has("pro_subscriptions", "subscription_code", sub)) return "paystack-pro";
    if (await has("sv_subscriptions", "subscription_code", sub)) return "paystack";
  }
  const cust = d.customer?.customer_code;
  if (cust) {
    const p = await has("pro_subscriptions", "customer_code", cust), v = await has("sv_subscriptions", "customer_code", cust);
    if (p && !v) return "paystack-pro";
  }
  return "paystack";   // the default keeps today's behaviour for everything not clearly Professional
}

Deno.serve(async (req) => {
  if (req.method === "GET" || req.method === "HEAD") return text(JSON.stringify({ ok: true, router: true, mode: MODE }));
  if (req.method !== "POST") return text(JSON.stringify({ error: "bad request" }), 405);
  try {
    const raw = await req.text();
    const sig = req.headers.get("x-paystack-signature") ?? req.headers.get("x-paystack-signature-256");
    let target = "paystack", headers: Record<string, string> = { "Content-Type": "application/json", Authorization: "Bearer " + SERVICE, apikey: SERVICE };
    if (sig) {
      if (!SECRET || !(await sigOk(raw, sig))) return text(JSON.stringify({ error: "bad signature" }), 401);
      headers["x-paystack-signature"] = sig;
      let ev: any = {}; try { ev = JSON.parse(raw); } catch (_) { /* a signed non-JSON ping still goes to the default */ }
      target = await pickTarget(ev, async (t, c, v) => { const r = await db.from(t).select(c, { head: true, count: "exact" }).eq(c, v); return (r.count ?? 0) > 0 && !r.error && (t.startsWith("pro_") ? true : true); });
      if (target === "paystack-pro") { const { count } = await db.from("pro_plans").select("key", { count: "exact", head: true }); if (!count) target = "paystack"; }   // Professional not set up: leave everything with the existing function
    } else {
      const a = req.headers.get("authorization"); if (a) headers.Authorization = a;   // not a webhook: pass user requests through unchanged
    }
    const r = await fetch(`${URL_}/functions/v1/${target}`, { method: "POST", headers, body: raw });
    return text(await r.text(), r.status);   // the product function's answer (and status) goes back to Paystack, so failures are retried
  } catch (e) {
    console.log("router error", String((e as Error)?.message ?? e));
    return text(JSON.stringify({ error: "router failed" }), 500);
  }
});
