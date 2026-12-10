// Shigo Professional subscriptions on the existing Paystack account. Separate from Shigo Verified:
// own plans, own tables (pro_*), own entitlement date (profiles.pro_until). The Verified function is untouched.
// Secrets: PAYSTACK_SECRET_KEY (already set). Optional: PAYSTACK_WEBHOOK_SECRET, SITE_URL.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SITE = (Deno.env.get("SITE_URL") || "https://shigo-connect.pages.dev").replace(/\/+$/, "");
const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || SERVICE;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-paystack-signature",
  "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS",
};
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const SECRET = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
const WSECRET = Deno.env.get("PAYSTACK_WEBHOOK_SECRET") || SECRET;
const MODE = SECRET.startsWith("sk_live_") ? "live" : "test";
// The ONLY source of truth for Professional prices (kobo). The browser can never change these.
const PLANS: Record<string, { name: string; amount: number; interval: string; months: number }> = {
  monthly: { name: "Shigo Professional Monthly", amount: 350000, interval: "monthly", months: 1 },
  quarterly: { name: "Shigo Professional Quarterly", amount: 900000, interval: "quarterly", months: 3 },
  yearly: { name: "Shigo Professional Yearly", amount: 3000000, interval: "annually", months: 12 },
};
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function ps(path: string, method = "GET", body?: unknown) {
  const r = await fetch("https://api.paystack.co" + path, { method, headers: { Authorization: "Bearer " + SECRET, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return await r.json().catch(() => ({ status: false, message: "Bad response from Paystack" }));
}
async function hmacHex(key: string, msg: string, algo = "SHA-512") {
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
async function userFrom(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await db.auth.getUser(t);
  return data?.user ?? null;
}
async function isFounder(req: Request, u: { id: string }) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  try {
    const asUser = createClient(URL_, ANON, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false } });
    const { data } = await asUser.rpc("is_admin");
    if (data === true) return true;
  } catch (_) { /* fall through */ }
  const { data: f } = await db.from("platform_founder").select("user_id").maybeSingle();
  return f?.user_id === u.id;
}
async function keyFromCode(code?: string | null) {
  if (!code) return null;
  const { data } = await db.from("pro_plans").select("key").eq("mode", MODE).eq("code", code).maybeSingle();
  return data?.key ?? null;
}
const planOf = (t: any) => t?.plan_object?.plan_code ?? t?.plan?.plan_code ?? (typeof t?.plan === "string" ? t.plan : null);

// Confirms a transaction against our records, and only then grants the paid period (one atomic database step, exactly once).
async function settle(userId: string, planKey: string, t: any, reference: string, kind: "initial" | "renewal") {
  if (!t) return { status: "pending" };
  if (t.status === "abandoned" || t.status === "failed") {
    await db.from("pro_payments").update({ status: t.status }).eq("reference", reference).neq("status", "success");
    return { status: t.status };
  }
  if (t.status !== "success") return { status: "pending" };
  const plan = PLANS[planKey];
  const wrongUser = t.metadata?.user_id && t.metadata.user_id !== userId;
  if (!plan || t.currency !== "NGN" || t.amount !== plan.amount || t.reference !== reference || wrongUser) {
    await db.from("pro_payments").update({ status: "rejected" }).eq("reference", reference).neq("status", "success");
    return { status: "rejected" };
  }
  const { data, error } = await db.rpc("pro_apply_payment", {
    p_user: userId, p_plan: planKey, p_reference: reference, p_paystack_id: t.id, p_amount: t.amount, p_currency: t.currency,
    p_email: t.customer?.email ?? null, p_customer: t.customer?.customer_code ?? null, p_months: plan.months, p_kind: kind,
  });
  if (error) throw new Error(error.message);
  return { status: "success", pro_until: data?.pro_until ?? null };
}

async function ensurePlans() {
  const out: Record<string, string> = {};
  const { data: have, error: readErr } = await db.from("pro_plans").select("key,code").eq("mode", MODE);
  if (readErr) throw new Error("Can’t read pro_plans: " + readErr.message);
  (have ?? []).forEach((r) => { out[r.key] = r.code; });
  const listed = await ps("/plan?perPage=100");
  if (listed?.status === false) throw new Error("Paystack said: " + (listed.message ?? "request failed") + ". Check PAYSTACK_SECRET_KEY.");
  for (const [key, p] of Object.entries(PLANS)) {
    if (out[key]) continue;
    let code = Deno.env.get("PAYSTACK_PLAN_PRO_" + MODE.toUpperCase() + "_" + key.toUpperCase()) || "";
    if (!code) code = (listed?.data ?? []).find((x: any) => x.name === p.name && x.amount === p.amount && x.interval === p.interval && x.currency === "NGN")?.plan_code ?? "";
    if (!code) {
      const r = await ps("/plan", "POST", { name: p.name, amount: p.amount, interval: p.interval, currency: "NGN" });
      if (!r?.status) throw new Error("Paystack couldn’t create the " + key + " plan: " + (r?.message ?? "no answer"));
      code = r?.data?.plan_code ?? "";
    }
    if (!code) throw new Error("Paystack didn’t return a plan code for " + key + ".");
    const { error } = await db.from("pro_plans").upsert({ mode: MODE, key, code }, { onConflict: "mode,key", ignoreDuplicates: true });
    if (error) throw new Error("Couldn’t save the " + key + " plan: " + error.message);
    out[key] = code;
  }
  return out;
}

async function webhook(raw: string, sig: string) {
  if (!SECRET || !(await sigOk(raw, sig))) return json({ error: "bad signature" }, 401);
  let ev: any; try { ev = JSON.parse(raw); } catch (_) { return json({ ok: true, ignored: "not json" }); }
  const d = ev?.data ?? {}, name: string = String(ev?.event ?? "");
  if (!name) return json({ ok: true, ignored: "no event" });
  const key = "pro:" + name + ":" + (d.id ?? d.reference ?? d.subscription_code ?? d.invoice_code ?? crypto.randomUUID());
  const { data: seen } = await db.from("paystack_events").select("event_key").eq("event_key", key).maybeSingle();
  if (seen) return json({ ok: true, duplicate: true });
  const subBy = async (code?: string, cust?: string, email?: string) => {
    if (code) { const r = await db.from("pro_subscriptions").select("*").eq("subscription_code", code).maybeSingle(); if (r.data) return r.data; }
    if (cust) { const r = await db.from("pro_subscriptions").select("*").eq("customer_code", cust).maybeSingle(); if (r.data) return r.data; }
    if (email) {
      const r = await db.from("pro_payments").select("user_id").ilike("email", email).not("user_id", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (r.data?.user_id) return (await db.from("pro_subscriptions").select("*").eq("user_id", r.data.user_id).maybeSingle()).data ?? { user_id: r.data.user_id };
    }
    return null;
  };
  try {
    if (name === "charge.success") {
      const ref: string = d.reference;
      const { data: row } = await db.from("pro_payments").select("*").eq("reference", ref).maybeSingle();
      const t = (await ps("/transaction/verify/" + encodeURIComponent(ref)))?.data;   // never trust the payload: ask Paystack directly
      if (row) await settle(row.user_id, row.plan, t, ref, row.kind);
      else if (t?.status === "success") {
        const sub = await subBy(undefined, t.customer?.customer_code, t.customer?.email);
        const planKey = (await keyFromCode(planOf(t))) ?? sub?.plan;
        const uid = sub?.user_id ?? (t.metadata?.product === "shigo_professional" ? t.metadata?.user_id : null);
        if (uid && planKey) await settle(uid, planKey, t, ref, "renewal"); else console.log("unmatched professional charge", ref);
      }
    } else if (name === "subscription.create") {
      const sub = await subBy(undefined, d.customer?.customer_code, d.customer?.email);
      if (sub?.user_id) await db.from("pro_subscriptions").upsert({ user_id: sub.user_id, subscription_code: d.subscription_code, customer_code: d.customer?.customer_code ?? sub.customer_code ?? null, auto_renew: sub.auto_renew ?? true, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    } else if (name === "invoice.payment_failed") {
      const sub = await subBy(d.subscription?.subscription_code ?? d.subscription_code, d.customer?.customer_code, d.customer?.email);
      if (sub?.user_id) { await db.from("pro_subscriptions").update({ status: "past_due", updated_at: new Date().toISOString() }).eq("user_id", sub.user_id); await db.from("notifications").insert({ user_id: sub.user_id, type: "billing", payload: { event: "professional_payment_failed" } }); }
    } else if (name === "subscription.disable" || name === "subscription.not_renew") {
      const sub = await subBy(d.subscription_code, d.customer?.customer_code, d.customer?.email);
      if (sub?.user_id) {
        const live = sub.pro_until && new Date(sub.pro_until) > new Date();
        await db.from("pro_subscriptions").update({ auto_renew: false, next_billing: null, status: live ? "non_renewing" : "cancelled", updated_at: new Date().toISOString() }).eq("user_id", sub.user_id);
      }
    }   // invoice.create / invoice.update / expiring cards: recorded only. Access is never extended from an invoice.
  } catch (e) {
    console.log("pro webhook error", name, String((e as Error)?.message ?? e));
    return json({ error: "processing failed, please retry" }, 500);
  }
  await db.from("paystack_events").insert({ event_key: key, event: name });
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method === "HEAD") return new Response(null, { status: 200, headers: cors });
  if (req.method === "GET") {
    const { count } = await db.from("pro_plans").select("key", { count: "exact", head: true }).eq("mode", MODE);
    return json({ ok: true, product: "professional", secretSet: !!SECRET, mode: MODE, plansReady: count ?? 0 });
  }
  if (req.method !== "POST") return json({ error: "bad request" }, 400);
  try {
    const raw = await req.text();
    const sig = req.headers.get("x-paystack-signature") ?? req.headers.get("x-paystack-signature-256");
    if (sig) return await webhook(raw, sig);
    let body: any = {}; try { body = JSON.parse(raw || "{}"); } catch (_) { return json({ ok: true, ignored: "not json" }); }
    if (typeof body?.event === "string" && body.data !== undefined && !req.headers.get("authorization")) return json({ ok: true, ignored: "unsigned event" });
    if (!SECRET) return json({ error: "Payments aren’t configured yet." }, 503);
    const u = await userFrom(req);
    if (!u) return json({ error: "Please sign in." }, 401);

    if (body.action === "setup") {
      if (!(await isFounder(req, u))) return json({ error: "Not allowed. Only the founder account can create the plans." }, 403);
      try { return json({ mode: MODE, plans: await ensurePlans() }); } catch (e) { return json({ error: String((e as Error)?.message ?? e) }, 502); }
    }
    if (body.action === "init") {
      const planKey = String(body.plan), plan = PLANS[planKey];
      if (!plan || !u.email) return json({ error: "Invalid plan." }, 400);
      // Payment is only for APPROVED professionals, and only for accounts in good standing. Payment never creates verification.
      const { data: prof } = await db.from("pro_profiles").select("verification_status").eq("owner_id", u.id).maybeSingle();
      if (prof?.verification_status !== "approved") return json({ error: "Your professional application must be approved before you can subscribe." }, 403);
      const { data: acct } = await db.from("profiles").select("account_status,suspended_until").eq("id", u.id).maybeSingle();
      if (acct?.account_status === "banned" || (acct?.account_status === "suspended" && acct.suspended_until && new Date(acct.suspended_until) > new Date())) return json({ error: "Your account can’t subscribe right now." }, 403);
      const since = new Date(Date.now() - 3600_000).toISOString();
      const { count } = await db.from("pro_payments").select("id", { count: "exact", head: true }).eq("user_id", u.id).gte("created_at", since);
      if ((count ?? 0) >= 6) return json({ error: "Too many attempts. Please try again later." }, 429);
      const { data: sub } = await db.from("pro_subscriptions").select("*").eq("user_id", u.id).maybeSingle();
      if (sub?.auto_renew && sub.pro_until && new Date(sub.pro_until) > new Date()) return json({ error: "You’re already subscribed." }, 409);
      const { data: pr, error: prErr } = await db.from("pro_plans").select("code").eq("mode", MODE).eq("key", planKey).maybeSingle();
      if (prErr) return json({ error: "Couldn’t read the plans: " + prErr.message }, 500);
      if (!pr) return json({ error: "Professional plans aren’t set up for " + MODE + " mode yet. The founder must create them first." }, 503);
      const reference = "pro_" + crypto.randomUUID().replaceAll("-", "");
      const { error: insErr } = await db.from("pro_payments").insert({ reference, user_id: u.id, plan: planKey, amount_kobo: plan.amount, currency: "NGN", status: "pending", kind: "initial", email: u.email, mode: MODE });
      if (insErr) return json({ error: "Couldn’t record the payment: " + insErr.message }, 500);
      const r = await ps("/transaction/initialize", "POST", { email: u.email, amount: plan.amount, currency: "NGN", reference, plan: pr.code, callback_url: SITE + "/?pro=1", metadata: { user_id: u.id, plan: planKey, product: "shigo_professional" } });
      if (!r?.status) {
        console.log("pro initialize failed", MODE, r?.message);
        const stale = /plan not found/i.test(r?.message ?? "") ? " The saved plan codes don’t exist in " + MODE + " mode. The founder should create the plans again." : "";
        return json({ error: "Paystack said: " + (r?.message ?? "no answer") + "." + stale }, 502);
      }
      return json({ url: r.data.authorization_url, reference });
    }
    if (body.action === "verify") {
      const ref = String(body.reference ?? "");
      const { data: row } = await db.from("pro_payments").select("*").eq("reference", ref).maybeSingle();
      if (!row || row.user_id !== u.id) return json({ error: "Payment not found." }, 404);
      if (row.status === "success") return json({ status: "success" });
      return json(await settle(u.id, row.plan, (await ps("/transaction/verify/" + encodeURIComponent(ref)))?.data, ref, row.kind));
    }
    if (body.action === "cancel") {
      const { data: sub } = await db.from("pro_subscriptions").select("*").eq("user_id", u.id).maybeSingle();
      if (!sub) return json({ error: "No subscription found." }, 404);
      let code = sub.subscription_code as string | null;
      if (!code && sub.customer_code) { const l = await ps("/subscription?customer=" + encodeURIComponent(sub.customer_code)); code = l?.data?.find?.((x: any) => x.status === "active")?.subscription_code ?? null; }
      let stopped = false;
      if (code) { const s = await ps("/subscription/" + code), token = s?.data?.email_token; if (token) stopped = !!(await ps("/subscription/disable", "POST", { code, token }))?.status; }
      await db.from("pro_subscriptions").update({ auto_renew: false, next_billing: null, subscription_code: code ?? sub.subscription_code, status: sub.pro_until && new Date(sub.pro_until) > new Date() ? "non_renewing" : "cancelled", updated_at: new Date().toISOString() }).eq("user_id", u.id);
      return json({ ok: true, stopped });
    }
    return json({ error: "bad request" }, 400);
  } catch (e) {
    console.log("paystack-pro error", String((e as Error)?.message ?? e));
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
