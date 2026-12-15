/* Shigo account security (Stage 13): Google sign-in, forgotten password by emailed code, password change and email change by emailed codes.
   Every code is created, emailed, expired, rate-limited and checked by Supabase Auth on the server. This file never sees or stores a code except what the person types. */
const acS = { pw: { step: "idle", until: 0, busy: false, note: "" }, em: { step: "idle", email: "", until: 0, busy: false, v1: false, v2: false, note: "" }, rs: { step: "email", email: "", until: 0, busy: false, tries: 0, note: "" } };
const AC_WAIT = 60;   // seconds the Resend button stays locked (Supabase enforces its own limit too)
const acEmailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const acLeft = until => Math.max(0, Math.ceil((until - Date.now()) / 1000));
const acVal = i => (document.getElementById(i) || {}).value || "";
function acErr(m) {
  const s = String(m || "").toLowerCase(), w = /after (\d+) second/.exec(s);
  if (w) return `Please wait ${w[1]} seconds before asking for another code.`;
  if (s.includes("rate limit") || s.includes("too many") || s.includes("over_email")) return "Too many requests. Please wait a few minutes and try again.";
  if (s.includes("same") && s.includes("password")) return "Choose a password you haven’t used for this account.";
  if (s.includes("expired") || s.includes("invalid") || s.includes("otp") || s.includes("nonce") || s.includes("token")) return "That code is wrong or has expired. Check it, or ask for a new one.";
  if (s.includes("already") || s.includes("registered") || s.includes("exists")) return "That email address can’t be used.";
  if (s.includes("weak") || s.includes("password")) return "Choose a stronger password (at least 8 characters).";
  return "Something went wrong. Please try again.";
}
function acMsg(id, text, ok) { const el = document.getElementById(id); if (el) el.innerHTML = text ? `<div class="banner" style="margin-top:10px;${ok ? "" : "border-color:var(--bad,#c4232c)"}" role="alert">${esc(text)}</div>` : ""; }
const acBtn = (label, until, attrs, cls = "btn s") => { const n = acLeft(until); return `<button type="button" class="${cls}" ${attrs} data-cd="${until}" data-label="${esc(label)}" ${n ? "disabled" : ""}>${n ? label + " (" + n + "s)" : label}</button>`; };
setInterval(() => document.querySelectorAll("[data-cd]").forEach(b => { const n = acLeft(Number(b.dataset.cd)); b.disabled = n > 0; b.textContent = n ? b.dataset.label + " (" + n + "s)" : b.dataset.label; }), 1000);
(function () {
  const css = document.createElement("style");
  css.textContent = `.gbtn{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:50px;margin:14px 0 4px;border-radius:16px;border:1px solid rgba(0,0,0,.18);background:#fff;color:#1f1f1f;font-weight:700;font-size:16px;box-shadow:0 2px 8px rgba(0,0,0,.12),inset 0 1px 0 #fff;transition:transform .2s cubic-bezier(.34,1.56,.64,1)}
.gbtn:active{transform:scale(.97)}.gbtn svg{width:20px;height:20px;stroke:none;flex:none}
.orline{display:flex;align-items:center;gap:12px;margin:14px 0 2px;color:var(--muted);font-size:13px}.orline::before,.orline::after{content:"";flex:1;border-top:1px solid var(--line)}
.accode{letter-spacing:.35em;font-size:22px;text-align:center;font-weight:700}`;
  document.head.appendChild(css);
})();
/* ---------- Google ---------- */
const GOOGLE_G = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.9 2.4 30.4 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';
const googleBtn = () => `<button type="button" class="gbtn" data-google>${GOOGLE_G}<span>Continue with Google</span></button><div class="orline"><span>or use your email</span></div>`;
authService.google = async () => {
  try { localStorage.setItem(REM, "1"); } catch (e) {}
  sb = null; subscribe();
  const { error } = await client().auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } } });
  if (error) showMsg(/not enabled|unsupported provider/i.test(error.message) ? "Google sign-in isn’t switched on yet. Please use your email for now." : esc(friendly(error.message)));
};
/* ---------- forgotten password (signed out) ---------- */
function resetOpen(email) { acS.rs = { step: "email", email: email || "", until: 0, busy: false, tries: 0, note: "" }; state.reset = true; render(); }
function viewReset() {
  const R = acS.rs, wrap = body => `<div class="wrap"><header class="top">${logo}${themeBtn()}</header><div class="authbox"><h2>Reset your password</h2>${body}<div id="acrs-msg">${R.note ? `<div class="banner" style="margin-top:10px" role="status">${esc(R.note)}</div>` : ""}</div><p class="row" style="justify-content:center;margin-top:14px"><button type="button" class="lnk" data-ac="rs-close">Back to log in</button></p></div></div>`;
  if (R.step === "email") return wrap(`<p class="muted">We’ll email a 6-digit code to the address on your account. You can only choose a new password after entering it.</p><label for="rs-email">Email address</label><input id="rs-email" type="email" autocomplete="email" autocapitalize="none" value="${esc(R.email)}"><button type="button" class="btn p" style="width:100%;margin-top:16px" data-ac="rs-send" ${R.busy ? "disabled" : ""}>${R.busy ? "Sending…" : "Send code"}</button>`);
  return wrap(`<p class="muted">If an account exists for <b>${esc(R.email)}</b>, a 6-digit code is on its way. It expires soon, so use it now.</p><label for="rs-code">6-digit code</label><input id="rs-code" class="accode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8"><button type="button" class="btn p" style="width:100%;margin-top:16px" data-ac="rs-verify" ${R.busy ? "disabled" : ""}>${R.busy ? "Checking…" : "Verify code"}</button>
    <div style="display:flex;gap:8px;margin-top:10px">${acBtn("Resend code", R.until, 'data-ac="rs-send"')}<button type="button" class="btn s" data-ac="rs-back">Different email</button></div>
    <p class="muted" style="font-size:13px;margin-top:10px">Prefer a link? <button type="button" class="lnk" data-ac="rs-link">Email me a reset link instead</button></p>`);
}
async function acRsSend() {
  const R = acS.rs; if (R.busy || acLeft(R.until)) return;
  const email = (acVal("rs-email") || R.email).trim().toLowerCase();
  if (!acEmailOk(email)) return acMsg("acrs-msg", "Enter the email address on your account.");
  R.email = email; R.busy = true; R.tries = 0; render();
  const { error } = await client().auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  R.busy = false;
  if (error && /after \d+ second|rate limit|too many|over_email/i.test(error.message)) { R.step = "email"; R.note = acErr(error.message); return render(); }
  R.step = "code"; R.until = Date.now() + AC_WAIT * 1000; R.note = ""; render();   // same screen whether or not the account exists, so nobody can probe for accounts
}
async function acRsVerify() {
  const R = acS.rs, code = acVal("rs-code").replace(/\s/g, "");
  if (!/^\d{6,8}$/.test(code)) return acMsg("acrs-msg", "Enter the 6-digit code from your email.");
  if (R.tries >= 5) return acMsg("acrs-msg", "Too many wrong codes. Ask for a new code.");
  R.tries++; R.busy = true; state.recovery = true;   // a correct code signs you in; this makes the next screen "Set a new password"
  const { error } = await client().auth.verifyOtp({ email: R.email, token: code, type: "email" });
  R.busy = false;
  if (error) { state.recovery = false; R.note = acErr(error.message); return render(); }
  state.reset = false; render();
}
/* ---------- change password (signed in): code emailed to the current address ---------- */
function acPasswordCard() {
  const S = acS.pw, em = state.session ? state.session.user.email : "";
  const body = S.step === "idle"
    ? `<p class="muted" style="margin-bottom:10px">To keep your account safe we email a 6-digit code to <b>${esc(em)}</b> before a new password is accepted.</p><button type="button" class="btn p" data-ac="pw-send" ${S.busy ? "disabled" : ""}>${S.busy ? "Sending…" : "Email me a code"}</button>`
    : `<p class="muted" style="margin-bottom:6px">Code sent to <b>${esc(em)}</b>. It expires soon.</p><label for="acp-code">6-digit code</label><input id="acp-code" class="accode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8">
       <label for="acp-p1">New password</label><input id="acp-p1" type="password" autocomplete="new-password"><label for="acp-p2">Confirm new password</label><input id="acp-p2" type="password" autocomplete="new-password">
       <button type="button" class="btn p" style="width:100%;margin-top:12px" data-ac="pw-save" ${S.busy ? "disabled" : ""}>Change password</button><div style="display:flex;gap:8px;margin-top:8px">${acBtn("Resend code", S.until, 'data-ac="pw-send"')}<button type="button" class="btn s" data-ac="pw-cancel">Cancel</button></div>`;
  return `<div class="card"><h3>Change password</h3>${S.note ? `<div class="banner" style="margin:6px 0 10px" role="status">${esc(S.note)}</div>` : ""}${body}<div id="acpw-msg"></div></div>`;
}
async function acPwSend() {
  const S = acS.pw; if (S.busy || acLeft(S.until)) return;
  S.busy = true; const { error } = await client().auth.reauthenticate(); S.busy = false;
  if (error) { S.note = acErr(error.message); return render(); }
  S.step = "code"; S.until = Date.now() + AC_WAIT * 1000; S.note = "A code is on its way to your email."; render();
}
async function acPwSave() {
  const S = acS.pw, code = acVal("acp-code").replace(/\s/g, ""), a = acVal("acp-p1"), b = acVal("acp-p2");
  if (!/^\d{6,8}$/.test(code)) return acMsg("acpw-msg", "Enter the 6-digit code from your email.");
  if (a.length < 8) return acMsg("acpw-msg", "Use at least 8 characters.");
  if (a !== b) return acMsg("acpw-msg", "The passwords don’t match.");
  S.busy = true; const { error } = await client().auth.updateUser({ password: a, nonce: code }); S.busy = false;
  if (error) return acMsg("acpw-msg", acErr(error.message));
  S.step = "idle"; S.note = "Password changed."; render();
}
/* ---------- change email (signed in): a code to the current address AND a code to the new address ---------- */
function acEmailCard() {
  const S = acS.em, cur = state.session ? state.session.user.email : "";
  const body = S.step === "idle"
    ? `<p class="muted" style="margin-bottom:6px">Your email is <b>${esc(cur)}</b>. We’ll send a code to it and another to the new address. Nothing changes until both are entered.</p><label for="ace-new">New email address</label><input id="ace-new" type="email" autocomplete="email" autocapitalize="none" value="${esc(S.email)}"><button type="button" class="btn p" style="margin-top:12px" data-ac="em-send" ${S.busy ? "disabled" : ""}>${S.busy ? "Sending…" : "Send codes"}</button>`
    : `<p class="muted" style="margin-bottom:6px">Enter both codes. One went to <b>${esc(cur)}</b>, the other to <b>${esc(S.email)}</b>.</p>
       <label for="ace-c1">Code from your current email${S.v1 ? " ✓" : ""}</label><input id="ace-c1" class="accode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" ${S.v1 ? "disabled" : ""}>
       <label for="ace-c2">Code from the new email${S.v2 ? " ✓" : ""}</label><input id="ace-c2" class="accode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" ${S.v2 ? "disabled" : ""}>
       <button type="button" class="btn p" style="width:100%;margin-top:12px" data-ac="em-confirm" ${S.busy ? "disabled" : ""}>Confirm change</button><div style="display:flex;gap:8px;margin-top:8px">${acBtn("Resend codes", S.until, 'data-ac="em-send"')}<button type="button" class="btn s" data-ac="em-cancel">Cancel</button></div>`;
  return `<div class="card"><h3>Change email address</h3>${S.note ? `<div class="banner" style="margin:6px 0 10px" role="status">${esc(S.note)}</div>` : ""}${body}<div id="acem-msg"></div></div>`;
}
async function acEmSend() {
  const S = acS.em; if (S.busy || acLeft(S.until)) return;
  const cur = state.session.user.email.toLowerCase(), nw = (acVal("ace-new") || S.email).trim().toLowerCase();
  if (S.step === "idle" && !acEmailOk(nw)) return acMsg("acem-msg", "Enter a valid new email address.");
  if (nw === cur) return acMsg("acem-msg", "That is already your email address.");
  S.email = nw; S.busy = true; if (S.step === "idle") render();
  const { error } = await client().auth.updateUser({ email: nw }, { emailRedirectTo: location.origin + location.pathname });
  S.busy = false;
  if (error) { S.note = acErr(error.message); return render(); }
  S.step = "codes"; S.v1 = false; S.v2 = false; S.until = Date.now() + AC_WAIT * 1000; S.note = "Codes are on their way to both addresses."; render();
}
async function acEmConfirm() {
  const S = acS.em, cur = state.session.user.email, c1 = acVal("ace-c1").replace(/\s/g, ""), c2 = acVal("ace-c2").replace(/\s/g, "");
  if (!S.v1 && !/^\d{6,8}$/.test(c1)) return acMsg("acem-msg", "Enter the code from your current email.");
  if (!S.v2 && !/^\d{6,8}$/.test(c2)) return acMsg("acem-msg", "Enter the code from the new email.");
  S.busy = true;
  if (!S.v1) { const r = await client().auth.verifyOtp({ email: cur, token: c1, type: "email_change" }); if (r.error) { S.busy = false; return acMsg("acem-msg", "Current email: " + acErr(r.error.message)); } S.v1 = true; }
  if (!S.v2) { const r = await client().auth.verifyOtp({ email: S.email, token: c2, type: "email_change" }); if (r.error) { S.busy = false; S.note = "The code from your current email was accepted."; render(); return acMsg("acem-msg", "New email: " + acErr(r.error.message)); } S.v2 = true; }
  S.busy = false;
  try { await client().auth.refreshSession(); const u = await client().auth.getUser(); if (u.data && u.data.user && state.session) state.session.user = u.data.user; } catch (e) {}
  const done = S.email; acS.em = { step: "idle", email: "", until: 0, busy: false, v1: false, v2: false, note: "Email changed to " + done + "." }; render();
}
function acAct(a) {
  if (a === "rs-send") return acRsSend();
  if (a === "rs-verify") return acRsVerify();
  if (a === "rs-back") { acS.rs.step = "email"; acS.rs.note = ""; return render(); }
  if (a === "rs-close") { state.reset = false; return render(); }
  if (a === "rs-link") { authService.resetPassword(acS.rs.email); acS.rs.note = "If an account exists for that email, a reset link is on its way."; return render(); }
  if (a === "pw-send") return acPwSend();
  if (a === "pw-save") return acPwSave();
  if (a === "pw-cancel") { acS.pw = { step: "idle", until: 0, busy: false, note: "" }; return render(); }
  if (a === "em-send") return acEmSend();
  if (a === "em-confirm") return acEmConfirm();
  if (a === "em-cancel") { acS.em = { step: "idle", email: "", until: 0, busy: false, v1: false, v2: false, note: "" }; return render(); }
}
if (!state.session && typeof render === "function") render();
