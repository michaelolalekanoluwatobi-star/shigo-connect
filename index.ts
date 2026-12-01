// Shigo Verified: Paystack checkout, verification, webhook and cancellation.
// Secrets (set in Supabase, never in code): PAYSTACK_SECRET_KEY. Optional: PAYSTACK_WEBHOOK_SECRET, PAYSTACK_PLAN_MONTHLY / _QUARTERLY / _YEARLY.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SITE = "https://shigo-connect.pages.dev";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const SECRET = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
const WSECRET = Deno.env.get("PAYSTACK_WEBHOOK_SECRET") || SECRET;
// The ONLY source of truth for prices. The browser can never change these.
const PLANS: Record<string, { name: string; amount: number; interval: string; months: number }> = {
  monthly: { name: "Shigo Verified Monthly", amount: 150000, interval: "monthly", months: 1 },
  quarterly: { name: "Shigo Verified Quarterly", amount: 400000, interval: "quarterly", months: 3 },
  yearly: { name: "Shigo Verified Yearly", amount: 1200000, interval: "annually", months: 12 },
};
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function ps(path: string, method = "GET", body?: unknown) {
  const r = await fetch("https://api.paystack.co" + path, {
    method, headers: { Authorization: "Bearer " + SECRET, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
  return await r.json().catch(() => ({ status: false, message: "Bad response from Paystack" }));
}
async function hmacHex(key: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEq(a: string, b: string) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function userFrom(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await db.auth.getUser(t);
  return data?.user ?? null;
}
async function keyFromCode(code?: string | null) {
  if (!code) return null;
  const { data } = await db.from("sv_plans").select("key").eq("code", code).maybeSingle();
  return data?.key ?? null;
}
const planOf = (t: any) => t?.plan_object?.plan_code ?? t?.plan?.plan_code ?? (typeof t?.plan === "string" ? t.plan : null);

// Checks a Paystack transaction against our own records and, only if everything matches, grants the paid period.
async function settle(userId: string, planKey: string, t: any, reference: string, kind: "initial" | "renewal") {
  if (!t) return { status: "pending" };
  if (t.status === "abandoned" || t.status === "failed") {
    await db.from("sv_payments").update({ status: t.status }).eq("reference", reference).neq("status", "success");
    return { status: t.status };
  }
  if (t.status !== "success") return { status: "pending" };
  const plan = PLANS[planKey];
  const wrongUser = t.metadata?.user_id && t.metadata.user_id !== userId;
  if (!plan || t.currency !== "NGN" || t.amount !== plan.amount || t.reference !== reference || wrongUser) {
    await db.from("sv_payments").update({ status: "rejected" }).eq("reference", reference).neq("status", "success");
    return { status: "rejected" };
  }
  const { data, error } = await db.rpc("sv_apply_payment", {
    p_user: userId, p_plan: planKey, p_reference: reference, p_paystack_id: t.id, p_amount: t.amount, p_currency: t.currency,
    p_email: t.customer?.email ?? null, p_customer: t.customer?.customer_code ?? null, p_months: plan.months, p_kind: kind,
  });
  if (error) throw new Error(error.message);
  return { status: "success", verified_until: data?.verified_until ?? null };
}

async function ensurePlans() {
  const out: Record<string, string> = {};
  const { data: have } = await db.from("sv_plans").select("key,code");
  (have ?? []).forEach((r) => { out[r.key] = r.code; });
  const listed = await ps("/plan?perPage=100");
  for (const [key, p] of Object.entries(PLANS)) {
    if (out[key]) continue;
    let code = Deno.env.get("PAYSTACK_PLAN_" + key.toUpperCase()) || "";
    if (!code) code = (listed?.data ?? []).find((x: any) => x.name === p.name && x.amount === p.amount && x.interval === p.interval && x.currency === "NGN")?.plan_code ?? "";
    if (!code) { const r = await ps("/plan", "POST", { name: p.name, amount: p.amount, interval: p.interval, currency: "NGN" }); code = r?.data?.plan_code ?? ""; }
    if (!code) throw new Error("Paystack did not create the " + key + " plan. " + (listed?.message ?? ""));
    await db.from("sv_plans").upsert({ key, code }, { onConflict: "key", ignoreDuplicates: true });
    out[key] = code;
  }
  return out;
}

async function webhook(req: Request, raw: string, sig: string) {
  if (!SECRET || !safeEq(await hmacHex(WSECRET, raw), sig.toLowerCase())) return json({ error: "bad signature" }, 401);
  const ev = JSON.parse(raw), d = ev.data ?? {}, name: string = ev.event;
  const key = name + ":" + (d.id ?? d.reference ?? d.subscription_code ?? d.invoice_code ?? crypto.randomUUID());
  const { data: seen } = await db.from("paystack_events").select("event_key").eq("event_key", key).maybeSingle();
  if (seen) return json({ ok: true, duplicate: true });

  const subBy = async (code?: string, cust?: string, email?: string) => {
    if (code) { const r = await db.from("sv_subscriptions").select("*").eq("subscription_code", code).maybeSingle(); if (r.data) return r.data; }
    if (cust) { const r = await db.from("sv_subscriptions").select("*").eq("customer_code", cust).maybeSingle(); if (r.data) return r.data; }
    if (email) {
      const r = await db.from("sv_payments").select("user_id").ilike("email", email).not("user_id", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (r.data?.user_id) return (await db.from("sv_subscriptions").select("*").eq("user_id", r.data.user_id).maybeSingle()).data ?? { user_id: r.data.user_id };
    }
    return null;
  };

  if (name === "charge.success") {
    const ref: string = d.reference;
    const { data: row } = await db.from("sv_payments").select("*").eq("reference", ref).maybeSingle();
    const v = await ps("/transaction/verify/" + encodeURIComponent(ref));   // never trust the payload: ask Paystack directly
    const t = v?.data;
    if (row) await settle(row.user_id, row.plan, t, ref, row.kind);
    else if (t?.status === "success") {
      const sub = await subBy(undefined, t.customer?.customer_code, t.customer?.email);
      const planKey = (await keyFromCode(planOf(t))) ?? sub?.plan;
      const uid = sub?.user_id ?? (t.metadata?.product === "shigo_verified" ? t.metadata?.user_id : null);
      if (uid && planKey) await settle(uid, planKey, t, ref, "renewal");
      else console.log("unmatched charge", ref);
    }
  } else if (name === "subscription.create") {
    const sub = await subBy(undefined, d.customer?.customer_code, d.customer?.email);
    if (sub?.user_id) await db.from("sv_subscriptions").upsert({ user_id: sub.user_id, subscription_code: d.subscription_code, customer_code: d.customer?.customer_code ?? sub.customer_code ?? null, auto_renew: sub.auto_renew ?? true, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  } else if (name === "invoice.payment_failed") {
    const sub = await subBy(d.subscription?.subscription_code ?? d.subscription_code, d.customer?.customer_code, d.customer?.email);
    if (sub?.user_id) { await db.from("sv_subscriptions").update({ status: "past_due", updated_at: new Date().toISOString() }).eq("user_id", sub.user_id); await db.from("notifications").insert({ user_id: sub.user_id, type: "billing", payload: { event: "payment_failed" } }); }
  } else if (name === "subscription.disable" || name === "subscription.not_renew") {
    const sub = await subBy(d.subscription_code, d.customer?.customer_code, d.customer?.email);
    if (sub?.user_id) {
      const live = sub.verified_until && new Date(sub.verified_until) > new Date();
      await db.from("sv_subscriptions").update({ auto_renew: false, next_billing: null, status: live ? "non_renewing" : "cancelled", updated_at: new Date().toISOString() }).eq("user_id", sub.user_id);
    }
  }   // invoice.create, invoice.update, subscription.expiring_cards: recorded only; access is never extended from an invoice alone
  await db.from("paystack_events").insert({ event_key: key, event: name });
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "bad request" }, 400);
  try {
    const raw = await req.text(), sig = req.headers.get("x-paystack-signature");
    if (sig) return await webhook(req, raw, sig);
    const body = JSON.parse(raw || "{}");
    if (!SECRET) return json({ error: "Payments aren’t configured yet." }, 503);
    const u = await userFrom(req);
    if (!u) return json({ error: "Please sign in." }, 401);

    if (body.action === "setup") {   // founder only; creates or reuses the three Paystack plans once
      const { data: f } = await db.from("platform_founder").select("user_id").maybeSingle();
      if (f?.user_id !== u.id) return json({ error: "Not allowed." }, 403);
      return json({ plans: await ensurePlans() });
    }
    if (body.action === "init") {
      const planKey = String(body.plan), plan = PLANS[planKey];
      if (!plan || !u.email) return json({ error: "Invalid plan." }, 400);
      const since = new Date(Date.now() - 3600_000).toISOString();
      const { count } = await db.from("sv_payments").select("id", { count: "exact", head: true }).eq("user_id", u.id).gte("created_at", since);
      if ((count ?? 0) >= 6) return json({ error: "Too many attempts. Please try again later." }, 429);
      const { data: sub } = await db.from("sv_subscriptions").select("*").eq("user_id", u.id).maybeSingle();
      if (sub?.auto_renew && sub.verified_until && new Date(sub.verified_until) > new Date()) return json({ error: "You’re already subscribed." }, 409);
      const { data: pr } = await db.from("sv_plans").select("code").eq("key", planKey).maybeSingle();
      if (!pr) return json({ error: "Subscriptions aren’t set up yet." }, 503);
      const reference = "sv_" + crypto.randomUUID().replaceAll("-", "");
      await db.from("sv_payments").insert({ reference, user_id: u.id, plan: planKey, amount_kobo: plan.amount, currency: "NGN", status: "pending", kind: "initial", email: u.email });
      const r = await ps("/transaction/initialize", "POST", {
        email: u.email, amount: plan.amount, currency: "NGN", reference, plan: pr.code, callback_url: SITE + "/?sv=1",
        metadata: { user_id: u.id, plan: planKey, product: "shigo_verified" },
      });
      if (!r?.status) return json({ error: "Couldn’t start the payment. Please try again." }, 502);
      return json({ url: r.data.authorization_url, reference });
    }
    if (body.action === "verify") {
      const ref = String(body.reference ?? "");
      const { data: row } = await db.from("sv_payments").select("*").eq("reference", ref).maybeSingle();
      if (!row || row.user_id !== u.id) return json({ error: "Payment not found." }, 404);
      if (row.status === "success") return json({ status: "success" });
      const v = await ps("/transaction/verify/" + encodeURIComponent(ref));
      return json(await settle(u.id, row.plan, v?.data, ref, row.kind));
    }
    if (body.action === "cancel") {
      const { data: sub } = await db.from("sv_subscriptions").select("*").eq("user_id", u.id).maybeSingle();
      if (!sub) return json({ error: "No subscription found." }, 404);
      let code = sub.subscription_code as string | null;
      if (!code && sub.customer_code) { const l = await ps("/subscription?customer=" + encodeURIComponent(sub.customer_code)); code = l?.data?.find?.((x: any) => x.status === "active")?.subscription_code ?? null; }
      let stopped = false;
      if (code) {
        const s = await ps("/subscription/" + code), token = s?.data?.email_token;
        if (token) stopped = !!(await ps("/subscription/disable", "POST", { code, token }))?.status;
      }
      await db.from("sv_subscriptions").update({ auto_renew: false, next_billing: null, subscription_code: code ?? sub.subscription_code, status: sub.verified_until && new Date(sub.verified_until) > new Date() ? "non_renewing" : "cancelled", updated_at: new Date().toISOString() }).eq("user_id", u.id);
      return json({ ok: true, stopped });
    }
    return json({ error: "bad request" }, 400);
  } catch (e) {
    console.log("paystack function error", String(e?.message ?? e));
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
