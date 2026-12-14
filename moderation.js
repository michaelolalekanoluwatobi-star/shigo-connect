/* Shigo moderation (Phase 10): content reports, Feed/Status moderation and team permissions.
   Screens only: every action is checked again in the database against the permission it needs, and written to the audit log. */
const MOD_TABS = ["feedmod", "statusmod", "creports", "team"];
const MOD_REASONS = [["spam", "Spam"], ["scam", "Scam or fraud"], ["harassment", "Harassment or bullying"], ["nudity", "Nudity or sexual content"], ["violence", "Violence or threats"], ["misinformation", "False information"], ["impersonation", "Pretending to be someone else"], ["other", "Something else"]];
const modS = { uid: null, perms: null, loading: false, note: "", feed: { state: "active", q: "", list: [], loaded: false }, status: { state: "active", list: [], loaded: false, urls: {} }, reports: { state: "open", list: [], loaded: false, urls: {} }, team: { members: [], perms: [], loaded: false }, rep: null };
const modHas = p => isAdmin() || !!(modS.perms && modS.perms.includes(p));
const modAllowed = () => isAdmin() || !!(modS.perms && modS.perms.length);
(function () {
  const css = document.createElement("style");
  css.textContent = `#modrep{position:fixed;inset:0;z-index:95;background:rgba(0,0,0,.5);display:flex;align-items:flex-end;justify-content:center}
.rp-panel{width:100%;max-width:560px;max-height:88%;overflow:auto;border-radius:26px 26px 0 0;padding:18px 18px calc(env(safe-area-inset-bottom,0px) + 18px);background:linear-gradient(180deg,rgba(255,255,255,.2),rgba(255,255,255,.04)),var(--surface);color:var(--text);border:1px solid var(--glass-line);box-shadow:0 -12px 40px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.5);animation:csup .28s cubic-bezier(.2,.9,.3,1)}
.rp-r{display:block;width:100%;text-align:left;padding:12px 14px;margin:6px 0;border-radius:14px;background:var(--surface2);font-weight:600;border:2px solid transparent}.rp-r.on{border-color:#e11d2e}
.mod-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:99px;background:var(--surface2);font-size:12.5px;font-weight:700;margin:3px 4px 3px 0}.mod-chip button{color:#e5484d;font-weight:800}
.mod-thumb{max-width:110px;max-height:110px;border-radius:10px;margin:6px 6px 0 0;object-fit:cover}`;
  document.head.appendChild(css);
})();
async function modAfter() {
  if (!state.session || modS.loading) return;
  if (modS.uid !== state.session.user.id) { modS.uid = state.session.user.id; modS.perms = null; }
  if (modS.perms !== null) return;
  modS.loading = true; const { data, error } = await client().rpc("my_perms"); modS.loading = false;
  modS.perms = error ? [] : (data || []);
  if (modS.perms.length && !isAdmin()) render();
}
const modTabList = () => [["feedmod", "Feed", modHas("feed.moderate")], ["statusmod", "Status", modHas("status.moderate")], ["creports", "Content reports", modHas("reports.review")], ["team", "Team", isAdmin()]].filter(t => t[2]);
function modTabsHtml(base) {
  const mine = modTabList().map(([v, l]) => `<button class="${dash.tab === v ? "on" : ""}" data-mod="tab|${v}">${l}</button>`).join("");
  if (isAdmin()) return base + mine;
  const first = modTabList()[0]; if (first && !MOD_TABS.includes(dash.tab)) { dash.tab = first[0]; modLoad(first[0]); }
  return mine;
}
async function modLoad(t) {
  const c = client(); let r;
  if (t === "feedmod") { r = await c.rpc("admin_feed_list", { p_state: modS.feed.state, p_q: modS.feed.q || null, p_before: null }); if (!r.error) { modS.feed.list = r.data || []; modS.feed.loaded = true; } }
  else if (t === "statusmod") { r = await c.rpc("admin_status_list", { p_state: modS.status.state }); if (!r.error) { modS.status.list = r.data || []; modS.status.loaded = true; } }
  else if (t === "creports") { r = await c.rpc("admin_content_reports", { p_state: modS.reports.state }); if (!r.error) { modS.reports.list = r.data || []; modS.reports.loaded = true; } }
  else if (t === "team") { r = await c.rpc("admin_team_list"); if (!r.error) { modS.team.members = (r.data && r.data.members) || []; modS.team.perms = (r.data && r.data.permissions) || []; modS.team.loaded = true; } }
  else return;
  if (r.error) modS.note = r.error.message;
  render();
}
const modNote = () => modS.note ? `<div class="banner" style="margin-bottom:12px" role="status">${esc(modS.note)}</div>` : "";
const modSeg = (items, cur, act) => `<div class="seg" style="flex-wrap:wrap;margin-bottom:12px">${items.map(([v, l]) => `<button class="${cur === v ? "on" : ""}" data-mod="${act}|${v}">${l}</button>`).join("")}</div>`;
const modPill = s => `<span class="pill">${esc(s)}</span>`;
function modMedia(path, kind, urls, isPost) {
  if (!path) return "";
  if (isPost) return `<img loading="lazy" class="pic mod-thumb" src="${esc(feedUrl(path))}" alt="">`;
  const u = urls[path]; if (!u) return `<button class="btn s" style="padding:6px 12px;margin-top:6px" data-mod="vm|${esc(path)}">View ${kind === "video" ? "video" : "picture"}</button>`;
  return kind === "video" ? `<video class="mod-thumb" style="max-width:100%;max-height:260px" src="${esc(u)}" controls playsinline></video>` : `<img class="mod-thumb" style="max-width:100%;max-height:260px" src="${esc(u)}" alt="">`;
}
function modHtml(t) {
  if (t === "feedmod") {
    const F = modS.feed;
    return `${modNote()}${modSeg([["active", "Live"], ["removed", "Removed"], ["all", "All"]], F.state, "ff")}<div style="display:flex;gap:8px;margin-bottom:12px"><input id="modq" type="text" value="${esc(F.q)}" placeholder="Search posts or @handle" aria-label="Search" style="flex:1"><button class="btn s" data-mod="fs">Search</button></div>
    ${!F.loaded ? '<p class="muted">Loading…</p>' : F.list.length ? F.list.map(p => `<div class="card" style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(p.name)} <span class="muted" style="font-weight:500">@${esc(p.handle)}</span></b>${modPill(p.status)}</div>
      <div class="muted" style="font-size:12.5px">Account: ${esc(p.owner)} (@${esc(p.owner_username)}) · ${fmtD(p.created_at)} · ♥ ${p.likes} · 💬 ${p.comments}${p.open_reports ? ` · <b style="color:#e5484d">${p.open_reports} open report${p.open_reports > 1 ? "s" : ""}</b>` : ""}</div>
      ${p.body ? `<p style="white-space:pre-wrap;margin:8px 0">${esc(p.body)}</p>` : ""}${(p.media || []).map(m => modMedia(m, "photo", {}, true)).join("")}
      <div class="cta" style="margin-top:8px">${p.status === "active" ? `<button class="btn s" data-mod="rm|post|${p.id}">Remove</button>` : `<button class="btn s" data-mod="rs|post|${p.id}">Restore</button>`}</div></div>`).join("") : '<div class="card empty" style="margin:0 auto"><h3>Nothing here</h3>No posts match.</div>'}`;
  }
  if (t === "statusmod") {
    const S = modS.status;
    return `${modNote()}${modSeg([["active", "Live now"], ["removed", "Removed"]], S.state, "sf")}${!S.loaded ? '<p class="muted">Loading…</p>' : S.list.length ? S.list.map(s => `<div class="card" style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(s.name)}${s.is_pro ? " · Professional" : ""}</b>${modPill(s.state)}</div>
      <div class="muted" style="font-size:12.5px">@${esc(s.owner_username)} · ${esc(s.kind)} · ${esc(s.audience)} · ${fmtD(s.created_at)}${s.open_reports ? ` · <b style="color:#e5484d">${s.open_reports} open report${s.open_reports > 1 ? "s" : ""}</b>` : ""}</div>
      ${s.body ? `<p style="white-space:pre-wrap;margin:8px 0">${esc(s.body)}</p>` : ""}${modMedia(s.media, s.kind, S.urls, false)}
      <div class="cta" style="margin-top:8px">${s.state === "active" ? `<button class="btn s" data-mod="rm|status|${s.id}">Remove</button>` : `<button class="btn s" data-mod="rs|status|${s.id}">Restore</button>`}</div></div>`).join("") : '<div class="card empty" style="margin:0 auto"><h3>Nothing here</h3>No statuses to review.</div>'}`;
  }
  if (t === "creports") {
    const R = modS.reports, label = Object.fromEntries(MOD_REASONS);
    return `${modNote()}${modSeg([["open", "Open"], ["actioned", "Actioned"], ["dismissed", "Dismissed"]], R.state, "rf")}${!R.loaded ? '<p class="muted">Loading…</p>' : R.list.length ? R.list.map(g => `<div class="card" style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(g.kind)} · ${g.count} report${g.count > 1 ? "s" : ""}</b>${modPill(g.target_state)}</div>
      <div class="muted" style="font-size:12.5px">${(g.reasons || []).map(x => esc(label[x] || x)).join(", ")} · by ${esc(g.owner || "unknown")} · latest ${fmtD(g.latest)}</div>
      ${g.preview ? `<p style="white-space:pre-wrap;margin:8px 0">${esc(g.preview)}</p>` : ""}${(g.details || []).map(d => `<p class="muted" style="font-size:12.5px">“${esc(d)}”</p>`).join("")}${modMedia(g.media, g.media_kind, R.urls, g.kind === "post")}
      <div class="cta" style="margin-top:8px">${g.target_state === "active" && modHas(g.kind === "status" ? "status.moderate" : "feed.moderate") ? `<button class="btn s" data-mod="rm|${g.kind}|${g.target_id}">Remove content</button>` : ""}${g.target_state === "removed" && modHas(g.kind === "status" ? "status.moderate" : "feed.moderate") ? `<button class="btn s" data-mod="rs|${g.kind}|${g.target_id}">Restore</button>` : ""}${R.state === "open" ? `<button class="btn s" data-mod="dm|${g.kind}|${g.target_id}">Dismiss</button>` : ""}</div></div>`).join("") : '<div class="card empty" style="margin:0 auto"><h3>No reports</h3>Nothing to review right now.</div>'}`;
  }
  if (t === "team") {
    const T = modS.team;
    return `${modNote()}<div class="card"><h3>Add or change a moderator</h3><p class="muted" style="font-size:13px;margin:4px 0 8px">Give a member only the permissions they need. Every change is written to the history.</p>
    <label for="tmu">Username</label><input id="tmu" type="text" autocapitalize="none" placeholder="username"><label for="tmp">Permission</label><select id="tmp">${T.perms.map(p => `<option value="${esc(p.key)}">${esc(p.key)} — ${esc(p.description)}</option>`).join("")}</select>
    <button class="btn p" style="margin-top:10px" data-mod="tgrant">Grant permission</button></div>
    ${!T.loaded ? '<p class="muted">Loading…</p>' : T.members.length ? T.members.map(m => `<div class="card" style="margin-top:10px"><div style="display:flex;align-items:center;gap:10px">${avatar(m.name, "sm", m.avatar_url)}<b>${esc(m.name)} <span class="muted" style="font-weight:500">@${esc(m.username)}</span></b></div><div style="margin-top:6px">${(m.perms || []).map(p => `<span class="mod-chip">${esc(p)}<button data-mod="trev|${esc(m.username)}|${esc(p)}" aria-label="Revoke ${esc(p)}">✕</button></span>`).join("")}</div></div>`).join("") : '<p class="muted" style="margin-top:10px">No moderators yet. Only you have admin permissions.</p>'}`;
  }
  return "";
}
/* ---------- report sheet (any member) ---------- */
function modReportOpen(kind, id) {
  modS.rep = { kind, id, reason: "", details: "", busy: false, note: "" };
  if (typeof stS !== "undefined" && stS.v) { stS.v.paused = true; const v = document.querySelector("#stview video"); if (v) v.pause(); }
  let o = document.getElementById("modrep");
  if (!o) { o = document.createElement("div"); o.id = "modrep"; document.body.appendChild(o); o.addEventListener("click", e => { if (e.target === o) modReportClose(); }); o.addEventListener("input", e => { if (modS.rep && e.target.id === "rpd") modS.rep.details = e.target.value; }); }
  modRepPaint();
}
function modRepPaint() {
  const R = modS.rep, o = document.getElementById("modrep"); if (!R || !o) return;
  o.innerHTML = `<div class="rp-panel" role="dialog" aria-label="Report"><div style="display:flex;justify-content:space-between;align-items:center"><h3>Report this ${esc(R.kind)}</h3><button class="icon-btn" data-mod="rclose" aria-label="Close">✕</button></div>
  <p class="muted" style="font-size:13px;margin:4px 0 8px">Reports are private. Moderators review them and the person is not told who reported.</p>
  ${MOD_REASONS.map(([v, l]) => `<button class="rp-r ${R.reason === v ? "on" : ""}" data-mod="rsel|${v}" aria-pressed="${R.reason === v}">${l}</button>`).join("")}
  <label for="rpd">Details (optional)</label><textarea id="rpd" maxlength="500" style="min-height:70px">${esc(R.details)}</textarea>
  ${R.note ? `<div class="banner" role="alert" style="margin-top:8px">${esc(R.note)}</div>` : ""}<button class="btn p" style="width:100%;margin-top:12px" data-mod="rsend" ${R.busy ? "disabled" : ""}>${R.busy ? "Sending…" : "Send report"}</button></div>`;
}
function modReportClose() { modS.rep = null; const o = document.getElementById("modrep"); if (o) o.remove(); if (typeof stS !== "undefined" && stS.v) { stS.v.paused = false; const v = document.querySelector("#stview video"); if (v) v.play().catch(() => {}); } }
async function modAct(a) {
  const [k, x, y] = a.split("|"), c = client(); modS.note = "";
  if (k === "tab") { dash.tab = x; render(); return modLoad(x); }
  if (k === "ff") { modS.feed.state = x; return modLoad("feedmod"); }
  if (k === "fs") { modS.feed.q = ((document.getElementById("modq") || {}).value || "").trim(); return modLoad("feedmod"); }
  if (k === "sf") { modS.status.state = x; return modLoad("statusmod"); }
  if (k === "rf") { modS.reports.state = x; return modLoad("creports"); }
  if (k === "vm") { const u = await stUrl(x); modS.status.urls[x] = u; modS.reports.urls[x] = u; return render(); }
  if (k === "rm" || k === "rs") {
    const why = prompt(k === "rm" ? "Why is this being removed? The owner will see this." : "Why is this being restored?"); if (why === null) return;
    const { error } = await c.rpc(k === "rm" ? "admin_content_remove" : "admin_content_restore", { p_kind: x, p_id: y, p_reason: why });
    modS.note = error ? error.message : k === "rm" ? "Removed. The owner was notified." : "Restored."; return modLoad(dash.tab);
  }
  if (k === "dm") {
    const why = prompt("Note (optional):"); if (why === null) return;
    const { error } = await c.rpc("admin_report_dismiss", { p_kind: x, p_id: y, p_note: why }); modS.note = error ? error.message : "Report dismissed."; return modLoad("creports");
  }
  if (k === "tgrant") {
    const u = ((document.getElementById("tmu") || {}).value || "").trim(), p = (document.getElementById("tmp") || {}).value || "";
    if (!u || !p) { modS.note = "Enter a username and choose a permission."; return render(); }
    const { error } = await c.rpc("admin_team_set", { p_username: u, p_perm: p, p_on: true }); modS.note = error ? error.message : "Permission granted to @" + u + "."; return modLoad("team");
  }
  if (k === "trev") {
    if (!confirm("Remove " + y + " from @" + x + "?")) return;
    const { error } = await c.rpc("admin_team_set", { p_username: x, p_perm: y, p_on: false }); modS.note = error ? error.message : "Permission removed."; return modLoad("team");
  }
  if (k === "rsel") { if (modS.rep) { modS.rep.reason = x; modRepPaint(); } return; }
  if (k === "rclose") return modReportClose();
  if (k === "rsend") {
    const R = modS.rep; if (!R || R.busy) return;
    if (!R.reason) { R.note = "Choose a reason first."; return modRepPaint(); }
    R.busy = true; R.note = ""; modRepPaint();
    const { error } = await c.rpc("content_report", { p_kind: R.kind, p_id: R.id, p_reason: R.reason, p_details: R.details });
    if (error) { R.busy = false; R.note = error.message; return modRepPaint(); }
    modReportClose(); flash("Report sent", "Thank you. Moderators will review it.");
  }
}
