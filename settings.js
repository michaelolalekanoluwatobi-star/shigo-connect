/* Shigo Settings (Stage 12): a grouped settings hub with sub-pages.
   Every row opens something that already exists in Shigo. Rows for features Shigo does not have (for example a language choice) are not shown. */
const SI = {
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  badge: '<path d="M12 2l2.4 2.1 3.2-.3.9 3.1 2.8 1.6-1 3 1 3-2.8 1.6-.9 3.1-3.2-.3L12 22l-2.4-2.1-3.2.3-.9-3.1-2.8-1.6 1-3-1-3 2.8-1.6.9-3.1 3.2.3z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  brief: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',
  people: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-3.5 3-5.5 6-5.5s6 2 6 5.5M15.5 14.5c3 0 5.5 1.7 5.5 5"/>',
  contacts: '<rect x="5" y="3" width="14" height="18" rx="2"/><circle cx="12" cy="10" r="2.5"/><path d="M8 17c.5-2 2-3 4-3s3.5 1 4 3"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  feedback: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/><path d="m9 12 2 2 4-4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>'
};
const sico = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${SI[k]}</svg>`;
const settingsS = { busy: false, note: "" };
(function () {
  const css = document.createElement("style");
  css.textContent = `.spage{max-width:760px}
@media (min-width:900px){.spage.hub{max-width:1040px}.sgrid{display:grid;grid-template-columns:1fr 1fr;gap:0 22px;align-items:start}}
.sgt{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:0 8px 8px}
.sgw{margin-bottom:20px}
.sgroup{overflow:hidden;border-radius:22px;border:1px solid var(--glass-line);background:linear-gradient(180deg,rgba(255,255,255,.2),rgba(255,255,255,.03)),var(--glass);-webkit-backdrop-filter:blur(18px) saturate(180%);backdrop-filter:blur(18px) saturate(180%);box-shadow:var(--glass-sh),inset 0 1px 0 rgba(255,255,255,.5)}
.srow{position:relative;display:flex;align-items:center;gap:14px;width:100%;min-height:58px;padding:11px 16px;text-align:left;color:var(--text);font-size:16px;font-weight:600;transition:background .15s}
.srow+.srow::before{content:"";position:absolute;top:0;left:64px;right:0;border-top:1px solid var(--line)}
.srow:active{background:rgba(127,127,127,.14)}
.si{flex:none;width:36px;height:36px;border-radius:11px;display:grid;place-items:center;color:var(--brand);background:linear-gradient(135deg,rgba(47,91,255,.2),rgba(47,91,255,.06));box-shadow:inset 0 1px 0 rgba(255,255,255,.4)}
.si svg{width:20px;height:20px}.si.red{color:var(--hot,#c8102e);background:linear-gradient(135deg,rgba(225,29,46,.2),rgba(225,29,46,.06))}
.stx{display:flex;flex-direction:column;min-width:0;flex:1}.st1{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ss{font-size:12.5px;font-weight:500;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sch{flex:none;color:var(--muted);display:grid}.sch svg{width:18px;height:18px}
.srow.danger{color:var(--bad,#c4232c)}.srow.danger .si{color:var(--bad,#c4232c);background:linear-gradient(135deg,rgba(229,72,77,.2),rgba(229,72,77,.06))}
.sback{display:inline-flex;align-items:center;gap:6px;margin:0 0 14px;padding:8px 14px 8px 8px;border-radius:14px;font-weight:700;color:var(--brand)}.sback svg{width:20px;height:20px}
.dcard{border:1.5px solid var(--bad,#c4232c)}.dcard ul{margin:8px 0 0 18px;line-height:1.6}`;
  document.head.appendChild(css);
})();
const sRow = (icon, title, sub, attrs, o = {}) => {
  const inner = `<span class="si${o.red ? " red" : ""}">${sico(icon)}</span><span class="stx"><span class="st1">${title}</span>${sub ? `<span class="ss">${sub}</span>` : ""}</span>${o.noChev ? "" : `<span class="sch">${sico("chev")}</span>`}`;
  return o.href ? `<a class="srow" href="${o.href}" target="_blank" rel="noopener">${inner}</a>` : `<button class="srow${o.danger ? " danger" : ""}" ${attrs}>${inner}</button>`;
};
const sGroup = (title, rows) => `<section class="sgw" aria-label="${title}"><h4 class="sgt">${title}</h4><div class="sgroup">${rows.join("")}</div></section>`;
const PRO_LBL = { pending: "Under review", more_info: "More information needed", approved: "Approved", rejected: "Not approved", suspended: "Suspended", revoked: "Revoked" };
const settingsPage = () => { const p = window.__prefsPage; return p && SETTINGS_SUB[p] ? p : null; };
const modeLabel = () => ({ light: "Light", dark: "Dark", system: "System" }[theme.get()] || "System");
function viewSettings() {
  const p = settingsPage(); if (p) return settingsSub(p);
  const prof = typeof proS !== "undefined" && proS.me && proS.me.profile, pst = prof ? (PRO_LBL[prof.verification_status] || "Apply") : "Apply";
  const adm = isAdmin() || (typeof modAllowed === "function" && modAllowed());
  return `<div class="page spage hub">${bar("Settings")}${noteHtml()}<div class="sgrid">
  ${sGroup("Account and security", [sRow("user", "Account", "Your details and profile", 'data-go="prefs-account"'), sRow("shield", "Account &amp; Security", "Password", 'data-go="prefs-security"'), sRow("lock", "Privacy", "Online status and blocked people", 'data-go="prefs-privacy"')])}
  ${sGroup("Communication and experience", [sRow("bell", "Notifications", "", 'data-go="prefs-notifications"'), sRow("sun", "Appearance", modeLabel(), 'data-go="prefs-appearance"')])}
  ${sGroup("Shigo services", [sRow("badge", "Shigo Verified", typeof svActive === "function" && svActive() ? "Active" : "Not subscribed", 'data-go="prefs-verified"'), sRow("brief", "Shigo Professional", pst, 'data-go="prefs-professional"', { red: true })])}
  ${sGroup("Community and connections", [sRow("people", "Communities", "Public groups", 'data-go="groups"'), sRow("contacts", "Contacts", "People you have saved", 'data-go="contacts"')])}
  ${sGroup("Help and support", [sRow("help", "Help and support", "Your requests and answers", 'data-go="support"'), sRow("mail", "Contact support", "", 'data-pf="contact"'), sRow("feedback", "Feedback", "Tell us how to improve Shigo", 'data-pf="feedback"'), sRow("info", "About Shigo", "", 'data-go="prefs-about"'), sRow("doc", "Terms and conditions", "", "", { href: "terms.html" }), sRow("shield", "Privacy policy", "", "", { href: "privacy.html" })])}
  ${adm ? sGroup("Administration", [sRow("shield", isAdmin() ? "Admin panel" : "Moderation", isAdmin() ? "Founder dashboard" : "Review and moderate", 'data-go="admin"')]) : ""}
  ${sGroup("Account actions", [sRow("out", "Log out", "", "data-signout", { noChev: true }), sRow("trash", "Delete my account", "Permanent", 'data-go="prefs-delete"', { danger: true })])}</div></div>`;
}
const SETTINGS_SUB = {
  account: ["Account", () => { const u = state.session.user, p = state.profile || {}; return `<div class="card"><div style="display:flex;align-items:center;gap:14px">${avatar(p.full_name || u.email, "lg", p.avatar_url)}<div style="min-width:0"><b style="font-size:18px">${esc(p.full_name || "Your account")}</b><div class="muted">@${esc(p.username || "")}</div></div></div></div>
    <div class="card"><div class="tg"><span>Email</span><span class="muted" style="word-break:break-all">${esc(u.email)}</span></div>${p.created_at ? `<div class="tg"><span>Member since</span><span class="muted">${esc(new Date(p.created_at).toLocaleDateString())}</span></div>` : ""}<button class="btn p" style="margin-top:12px" data-go="profile">Edit profile</button></div>`; }],
  security: ["Account & Security", () => `<div class="card"><h3>Change password</h3><label for="cp1">New password</label><input id="cp1" type="password" autocomplete="new-password"><label for="cp2">Confirm new password</label><input id="cp2" type="password" autocomplete="new-password"><button class="btn p" style="margin-top:12px" data-s4="pw">Change password</button><p class="muted" style="font-size:13px;margin-top:10px">Use at least 8 characters.</p></div>`],
  privacy: ["Privacy", () => { const st = s3.settings || { show_online: true, show_last_seen: true }; const sw = (k, l) => `<div class="tg"><span>${l}</span><button class="btn s" style="padding:6px 16px" data-s3="priv" data-id="${k}" aria-pressed="${st[k]}">${st[k] ? "On" : "Off"}</button></div>`;
    return `<div class="card"><h3>Who can see your activity</h3>${sw("show_online", "Show when I’m online")}${sw("show_last_seen", "Show my last seen time")}<p class="muted" style="font-size:13px;margin-top:8px">“Show when I’m online” is live now. “Last seen” will take effect in a later update.</p></div>
    <div class="card"><h3>Blocked people</h3>${s3.blocked.length ? s3.blocked.map(p => `<div class="tg"><span>${esc(p.full_name)} <span class="muted">@${esc(p.username)}</span></span><button class="btn s" style="padding:6px 14px" data-s3="unblk" data-id="${p.id}">Unblock</button></div>`).join("") : `<p class="muted">You haven’t blocked anyone.</p>`}</div>`; }],
  notifications: ["Notifications", () => notifCard()],
  appearance: ["Appearance", () => { const cur = theme.get(), seg = [["light", "Light"], ["dark", "Dark"], ["system", "System"]].map(([v, l]) => `<button class="${cur === v ? "on" : ""}" data-theme-set="${v}">${l}</button>`).join(""); return `<div class="card"><h3>Theme</h3><p class="muted" style="margin-bottom:10px">Saved on this device.</p><div class="seg" role="group" aria-label="Theme">${seg}</div></div>`; }],
  verified: ["Shigo Verified", () => svCard()],
  professional: ["Shigo Professional", () => typeof proCard === "function" ? proCard() : ""],
  about: ["About Shigo", () => aboutCard()],
  delete: ["Delete my account", () => `<div class="card dcard"><h3 style="color:var(--bad,#c4232c)">This is permanent</h3><p style="margin-top:6px">Deleting your account cannot be undone. This is what happens:</p>
    <ul><li>Your profile, username and pictures are removed.</li><li>Your messages, voice notes and photos are removed.</li><li>Your Feed posts, comments and statuses are removed.</li><li>Your professional page, followers and documents are removed.</li><li>Any active Shigo Verified or Professional plan ends and is not refunded automatically.</li><li>You will be signed out on every device.</li></ul>
    <p class="muted" style="font-size:13px;margin-top:10px">If you only want a break, log out instead. You can always come back.</p></div>
    <div class="card"><h3>Confirm it is you</h3>${settingsS.note ? `<div class="banner" role="alert" style="margin-bottom:10px">${esc(settingsS.note)}</div>` : ""}
    <label for="dpw">Your password</label><input id="dpw" type="password" autocomplete="current-password">
    <label for="dtx">Type DELETE to confirm</label><input id="dtx" type="text" autocapitalize="characters" autocomplete="off">
    <label style="display:flex;gap:10px;align-items:flex-start;margin-top:12px;font-weight:600"><input id="dck" type="checkbox" style="width:auto;margin-top:3px"> I understand my account and data will be deleted permanently.</label>
    <button class="btn" style="width:100%;margin-top:14px;background:var(--bad,#c4232c);color:#fff" data-pf="delete" ${settingsS.busy ? "disabled" : ""}>${settingsS.busy ? "Deleting…" : "Permanently delete my account"}</button></div>`]
};
function settingsSub(p) {
  const [title, body] = SETTINGS_SUB[p];
  return `<div class="page spage">${bar(title)}<button class="sback" data-go="prefs" aria-label="Back to Settings">${sico("back")} Settings</button>${p === "security" || p === "privacy" ? noteHtml() : ""}${body()}</div>`;
}
const pfVal = i => (document.getElementById(i) || {}).value || "";
async function pfDelete() {
  const pw = pfVal("dpw"), tx = pfVal("dtx").trim(), ck = !!(document.getElementById("dck") || {}).checked, fail = m => { settingsS.busy = false; settingsS.note = m; render(); };
  settingsS.note = "";
  if (!pw) return fail("Enter your password to continue.");
  if (tx !== "DELETE") return fail("Type DELETE in capital letters to confirm.");
  if (!ck) return fail("Tick the box to confirm you understand.");
  settingsS.busy = true; render();
  const re = await client().auth.signInWithPassword({ email: state.session.user.email, password: pw });   // proves it is really you
  if (re.error || !re.data || !re.data.session) return fail("That password isn’t correct.");
  try {
    const r = await fetch(config.supabaseUrl + "/functions/v1/shigo", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + re.data.session.access_token, apikey: config.supabaseAnonKey }, body: JSON.stringify({ action: "delete-account" }) });
    const j = await r.json();
    if (!r.ok) return fail(j.error || "Couldn’t delete the account.");
    settingsS.busy = false; await removePush(); await authService.signOut(); location.hash = "welcome"; setTimeout(() => flash("Account deleted", "Your account has been removed."), 600);
  } catch (e) { fail("The server isn’t set up yet, so the account was not deleted."); }
}
function pfAct(a) {
  if (a === "delete") return pfDelete();
  if (a === "contact") { sup.form = { kind: "help", ru: "", cat: "", sub: "", body: "" }; sup.sel = null; return go("support"); }
  if (a === "feedback") { sup.form = { kind: "help", ru: "", cat: "", sub: "Feedback", body: "" }; sup.sel = null; return go("support"); }
}
if (location.hash.startsWith("#prefs-") && typeof render === "function") render();
