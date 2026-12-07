/* Shigo Professional, Phase 4: application, status screen and founder review.
   Loaded by index.html AFTER the main script (it shares that script's helpers: client, uid, esc, bar, ic, render, flash, okImg, resizeImage ...). */
const PRO_CATS = ["Business owner", "Entrepreneur", "Freelancer", "Graphic designer", "Photographer", "Fashion designer", "Artist", "Content creator", "Musician", "Digital marketer", "Developer", "Consultant", "Service provider", "Brand", "Other"];
const DOC_KINDS = { identity: "Identification", business_registration: "Business registration", portfolio: "Portfolio or work samples", other: "Other evidence" };
const PRO_LABEL = { pending: "Under review", more_info: "More information needed", approved: "Approved", rejected: "Not approved", suspended: "Suspended", revoked: "Revoked" };
const proS = { me: null, docs: [], loaded: false, form: null, note: "", busy: "", admin: { list: [], filter: "pending", sel: null, app: null, docs: [], doc: null, note: "", loaded: false } };
const proNote = () => proS.note ? `<div class="banner" style="margin:0 0 12px" role="status">${esc(proS.note)}</div>` : "";
const proVal = i => (document.getElementById(i) || {}).value || "";
const proFiles = i => [...(((document.getElementById(i) || {}).files) || [])];
const PRO_DOC_OK = f => /^(application\/pdf|image\/(jpeg|png|webp))$/.test(f.type) && f.size <= 10485760;

async function loadPro() {
  if (!state.session) return;
  const { data } = await client().rpc("my_pro"); proS.me = data || null; proS.docs = [];
  const app = proS.me && proS.me.application;
  if (app) { const r = await client().from("pro_documents").select("id,kind,mime,size_bytes,created_at").eq("application_id", app.id).order("created_at"); proS.docs = r.data || []; }
  proS.loaded = true;
}
const proCard = () => {
  const st = proS.me && proS.me.profile ? proS.me.profile.verification_status : null, lbl = PRO_LABEL[st];
  return `<div class="card"><h3>Shigo Professional</h3><p class="muted" style="margin-bottom:12px">${lbl ? "Status: " + lbl + "." : "For businesses, creators and independent professionals."}</p><button class="btn ${lbl ? "s" : "p"}" data-go="pro">${lbl ? "View application" : "Become a Shigo Professional"}</button></div>`;
};
const proBlank = () => ({ name: "", handle: "", category: PRO_CATS[0], bio: "", location: "", website: "", portfolio: "", contact: "", services: "", evidence: "", kind: "identity" });
function proRead() {
  if (!proS.form) return;
  proS.form = { name: proVal("pf-name"), handle: proVal("pf-handle"), category: proVal("pf-cat") || proS.form.category, bio: proVal("pf-bio"), location: proVal("pf-loc"), website: proVal("pf-web"), portfolio: proVal("pf-port"), contact: proVal("pf-contact"), services: proVal("pf-serv"), evidence: proVal("pf-evid"), kind: proVal("pf-kind") || proS.form.kind };
}
function proFormHtml() {
  const f = proS.form, L = (id, t, inner) => `<label for="${id}">${t}</label>${inner}`, inp = (id, v, ph = "", max = 200) => `<input id="${id}" type="text" maxlength="${max}" placeholder="${ph}" autocapitalize="none" value="${esc(v)}">`;
  const sel = (id, opts, v) => `<select id="${id}">${opts.map(o => `<option value="${esc(o[0])}" ${o[0] === v ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select>`;
  return `<div class="page">${bar("Apply", themeBtn())}<button class="btn s" data-s11="cancel" style="margin-bottom:12px">${ic("back")} Cancel</button>${proNote()}
  <div class="card"><h3>Your professional identity</h3>
    ${L("pf-name", "Professional or business name", inp("pf-name", f.name, "", 80))}
    ${L("pf-handle", "Handle (your professional username)", inp("pf-handle", f.handle, "e.g. michael_designs", 30))}
    ${L("pf-cat", "Category", sel("pf-cat", PRO_CATS.map(c => [c, c]), f.category))}
    ${L("pf-bio", "About you or your business", `<textarea id="pf-bio" maxlength="500">${esc(f.bio)}</textarea>`)}
    ${L("pf-loc", "Location (optional)", inp("pf-loc", f.location, "", 80))}
    ${L("pf-web", "Website (optional, starts with https://)", inp("pf-web", f.website, "https://", 300))}
    ${L("pf-port", "Portfolio link (optional)", inp("pf-port", f.portfolio, "https://", 300))}
    ${L("pf-contact", "Public contact info (optional)", inp("pf-contact", f.contact, "Anything you are happy for people to see", 200))}
    ${L("pf-serv", "Services or products (separate with commas)", inp("pf-serv", f.services, "Logo design, Branding", 400))}
  </div>
  <div class="card"><h3>Pictures (optional)</h3>
    ${L("pf-av", "Logo or profile picture", `<input id="pf-av" type="file" accept="image/*">`)}
    ${L("pf-cv", "Cover image", `<input id="pf-cv" type="file" accept="image/*">`)}
  </div>
  <div class="card"><h3>How can we verify you?</h3><p class="muted" style="font-size:13px;margin-bottom:8px">You don’t need a registered company. Independent professionals are welcome. Add whatever shows who you are: a website, social pages, past work, or documents.</p>
    ${L("pf-evid", "Tell us how to verify you", `<textarea id="pf-evid" maxlength="2000">${esc(f.evidence)}</textarea>`)}
    ${L("pf-kind", "Type of documents you are attaching", sel("pf-kind", Object.entries(DOC_KINDS), f.kind))}
    ${L("pf-docs", "Documents (up to 6 files: PDF, JPG, PNG or WebP, 10 MB each)", `<input id="pf-docs" type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp">`)}
    <p class="muted" style="font-size:12.5px;margin-top:8px">Your documents are private. Only the Shigo founder can open them, every view is logged, and they are deleted 30 days after a rejection or 12 months after approval, or when you delete your account.</p>
  </div>
  <button class="btn p" style="width:100%" data-s11="submit" ${proS.busy ? "disabled" : ""}>${proS.busy || "Submit application"}</button></div>`;
}
function viewPro() {
  const head = bar("Shigo Professional", themeBtn());
  if (!proS.loaded) { loadPro().then(() => render()); return `<div class="page">${head}<p class="muted">Loading…</p></div>`; }
  if (proS.form) return proFormHtml();
  const me = proS.me, p = me && me.profile, a = me && me.application, st = p && p.verification_status;
  if (!p) return `<div class="page">${head}${proNote()}<div class="card"><h3>Become a Shigo Professional</h3><p class="muted" style="margin:6px 0 10px">A separate professional identity for businesses, creators and independent professionals: its own name, logo, page and, soon, a place to share your work on Shigo Feed.</p><div class="tg"><span>1. Apply</span><span class="muted">Tell us who you are</span></div><div class="tg"><span>2. We review</span><span class="muted">We may ask for more</span></div><div class="tg"><span>3. Subscribe</span><span class="muted">After you’re approved</span></div><p class="muted" style="font-size:12.5px;margin-top:10px">Payment alone never makes anyone verified. Subscription plans open after the review step is live.</p><button class="btn p" style="margin-top:14px" data-s11="new">Start application</button></div></div>`;
  const tone = { approved: "Congratulations! Your professional identity is approved.", pending: "Your application is with the Shigo team. We’ll notify you when there’s a decision.", more_info: "We need a little more information before we can decide.", rejected: "We couldn’t approve this application.", suspended: "Your professional account is suspended. Contact support if you think this is a mistake.", revoked: "Your professional verification was revoked. Contact support if you think this is a mistake." }[st] || "";
  const canAdd = a && (a.status === "pending" || a.status === "more_info");
  return `<div class="page">${head}${proNote()}
  <div class="card"><div style="display:flex;align-items:center;gap:12px">${avatar(p.display_name, "", p.avatar_url)}<div><b>${esc(p.display_name)}</b><div class="muted" style="font-size:13px">@${esc(p.handle)} · ${esc(p.category)}</div></div></div>
    <div class="tg" style="margin-top:10px"><span>Status</span><span class="pill">${PRO_LABEL[st] || st}</span></div><p style="margin-top:8px">${tone}</p>
    ${a && a.reviewer_note ? `<div class="banner" style="margin-top:10px"><b>Message from Shigo:</b><br>${esc(a.reviewer_note)}</div>` : ""}
    ${st === "more_info" || st === "rejected" ? `<button class="btn p" style="margin-top:12px" data-s11="resubmit">${st === "rejected" ? "Apply again" : "Update and resubmit"}</button>` : ""}
    ${st === "approved" ? `<p class="muted" style="font-size:13px;margin-top:10px">Next: choose a Professional plan. Your red Professional badge and publishing on Shigo Feed turn on only while your plan is active. These arrive in the next updates.</p>` : ""}</div>
  ${proS.docs.length || canAdd ? `<div class="card"><h3>Your documents</h3>${proS.docs.map(d => `<div class="tg"><span>${esc(DOC_KINDS[d.kind] || d.kind)}</span><span class="muted" style="font-size:12px">${Math.max(1, Math.round(d.size_bytes / 1024))} KB · ${fmtD(d.created_at)}</span></div>`).join("") || '<p class="muted">No documents yet.</p>'}
    ${canAdd ? `<label for="pd-kind">Add another document</label><select id="pd-kind">${Object.entries(DOC_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select><input id="pd-files" type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" style="margin-top:8px"><button class="btn s" style="margin-top:10px" data-s11="adddoc">Upload</button>` : ""}</div>` : ""}
  ${p.bio || p.website || p.portfolio_url ? `<div class="card"><h3>Your details</h3>${p.bio ? `<p>${esc(p.bio)}</p>` : ""}${p.website ? `<p class="muted">${esc(p.website)}</p>` : ""}${p.portfolio_url ? `<p class="muted">${esc(p.portfolio_url)}</p>` : ""}</div>` : ""}</div>`;
}
async function proUpload(appId, files, kind) {   // returns how many files failed
  let bad = 0; const c = client();
  for (const f of files) {
    const ext = f.type === "application/pdf" ? "pdf" : f.type.split("/")[1], path = `${uid()}/${appId}/${crypto.randomUUID()}.${ext}`;
    const up = await c.storage.from("pro-docs").upload(path, f, { contentType: f.type, upsert: false });
    if (up.error) { bad++; continue; }
    const r = await c.rpc("pro_add_document", { p_app: appId, p_path: path, p_kind: kind, p_mime: f.type, p_size: f.size });
    if (r.error) bad++;
  }
  return bad;
}
async function proSubmit() {
  proRead(); const f = proS.form, c = client(); proS.note = "";
  const err = f.name.trim().length < 2 ? "Enter your professional or business name." : !/^[a-z0-9_]{3,30}$/i.test(f.handle.trim()) ? "Handle: 3 to 30 letters, numbers or underscores." : f.evidence.trim().length < 10 ? "Tell us how we can verify you." : [f.website, f.portfolio].some(u => u.trim() && !/^https:\/\/\S{3,300}$/i.test(u.trim())) ? "Links must start with https://" : "";
  const files = proFiles("pf-docs").slice(0, 6), avF = proFiles("pf-av")[0], cvF = proFiles("pf-cv")[0], badDoc = files.find(x => !PRO_DOC_OK(x));
  if (err || badDoc) { proS.note = err || badDoc.name + " can’t be used. Use PDF, JPG, PNG or WebP up to 10 MB."; return render(); }
  proS.busy = "Uploading…"; render();
  try {
    const pic = async (file, tag, max, square) => { if (!file) return ""; if (!okImg(file)) throw new Error("Pictures must be images under 15 MB."); const blob = await resizeImage(file, max, .85, square), path = `${uid()}/pro-${tag}-${Date.now()}.jpg`, st = c.storage.from("avatars"), r = await st.upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000" }); if (r.error) throw r.error; return st.getPublicUrl(path).data.publicUrl; };
    const avatarUrl = await pic(avF, "logo", 512, true), coverUrl = await pic(cvF, "cover", 1400, false);
    const { data: appId, error } = await c.rpc("pro_apply", { p_handle: f.handle.trim().toLowerCase(), p_name: f.name.trim(), p_category: f.category, p_bio: f.bio, p_location: f.location, p_website: f.website.trim(), p_portfolio: f.portfolio.trim(), p_contact: f.contact, p_services: f.services.split(",").map(x => x.trim()).filter(Boolean).slice(0, 20), p_evidence: f.evidence, p_avatar: avatarUrl, p_cover: coverUrl });
    if (error) throw new Error(error.message);
    const bad = files.length ? await proUpload(appId, files, f.kind) : 0;
    proS.form = null; proS.busy = ""; await loadPro();
    proS.note = bad ? "Application submitted, but " + bad + " document(s) didn’t upload. Add them below." : "Application submitted. We’ll notify you when there’s a decision.";
  } catch (e) { proS.busy = ""; proS.note = "Couldn’t submit: " + (e.message || "error"); }
  render();
}
/* ---------- founder review (all permission checks happen in the database) ---------- */
async function loadProAdmin() {
  if (!isAdmin()) return;
  const A = proS.admin, { data, error } = await client().rpc("admin_pro_list", { p_status: A.filter === "all" ? null : A.filter });
  A.list = data || []; A.note = error ? error.message : ""; A.loaded = true;
}
async function proAdminOpen(id) {
  const A = proS.admin, c = client(); A.sel = A.list.find(x => x.id === id) || null; A.app = null; A.docs = []; A.doc = null;
  if (A.sel && A.sel.application_id) {
    const [a, d] = await Promise.all([c.from("pro_applications").select("id,status,evidence_note,reviewer_note,submitted_at,reviewed_at").eq("id", A.sel.application_id).maybeSingle(), c.from("pro_documents").select("id,kind,mime,size_bytes,created_at").eq("application_id", A.sel.application_id).order("created_at")]);
    A.app = a.data; A.docs = d.data || [];
  }
}
function proAdminHtml() {
  const A = proS.admin; if (!A.loaded) return `<p class="muted">Loading…</p>`;
  const note = A.note ? `<div class="banner" style="margin-bottom:12px">${esc(A.note)}</div>` : "";
  if (A.sel) {
    const s = A.sel, st = s.status, b = (a, l, c = "s") => `<button class="btn ${c}" style="padding:8px 12px" data-s11="${a}">${l}</button>`;
    const acts = st === "pending" || st === "more_info" ? b("adec|approve", "Approve", "p") + b("adec|more_info", "Ask for more info") + b("adec|reject", "Reject")
      : st === "approved" ? b("aset|suspend", "Suspend") + b("aset|revoke", "Revoke verification")
      : st === "suspended" ? b("aset|reinstate", "Reinstate", "p") + b("aset|revoke", "Revoke") : st === "revoked" ? b("aset|restore", "Restore", "p") : "";
    const pub = st === "approved" || st === "suspended" ? (s.publishing_disabled ? b("aset|enable_publishing", "Enable publishing") : b("aset|disable_publishing", "Disable publishing")) : "";
    return `<button class="btn s" data-s11="aback" style="margin-bottom:12px">${ic("back")} Back</button>${note}
    <div class="card"><div style="display:flex;gap:12px;align-items:center">${avatar(s.display_name, "", s.avatar_url)}<div><b>${esc(s.display_name)}</b><div class="muted" style="font-size:13px">@${esc(s.handle)} · ${esc(s.category)}</div></div><span class="pill" style="margin-left:auto">${PRO_LABEL[st] || st}</span></div>
      <p class="muted" style="font-size:13px;margin-top:8px">Account: ${esc(s.owner_name)} (@${esc(s.owner_username)})</p>${s.bio ? `<p style="margin-top:8px">${esc(s.bio)}</p>` : ""}
      <div class="tg"><span>Location</span><span class="muted">${esc(s.location || "—")}</span></div><div class="tg"><span>Website</span><span class="muted" style="word-break:break-all">${esc(s.website || "—")}</span></div><div class="tg"><span>Portfolio</span><span class="muted" style="word-break:break-all">${esc(s.portfolio_url || "—")}</span></div><div class="tg"><span>Contact</span><span class="muted">${esc(s.contact_info || "—")}</span></div><div class="tg"><span>Services</span><span class="muted">${esc((s.services || []).join(", ") || "—")}</span></div></div>
    ${A.app ? `<div class="card"><h3>Application</h3><p style="white-space:pre-wrap">${esc(A.app.evidence_note)}</p><p class="muted" style="font-size:12.5px;margin-top:6px">Submitted ${fmtD(A.app.submitted_at)}${A.app.reviewer_note ? "<br>Last message sent: " + esc(A.app.reviewer_note) : ""}</p></div>` : ""}
    <div class="card"><h3>Documents (${A.docs.length})</h3>${A.docs.map(d => `<div class="tg"><span>${esc(DOC_KINDS[d.kind] || d.kind)}<br><span class="muted" style="font-size:12px">${esc(d.mime)} · ${Math.max(1, Math.round(d.size_bytes / 1024))} KB</span></span>${A.doc && A.doc.id === d.id ? `<a class="btn p" style="padding:8px 12px" href="${esc(A.doc.url)}" target="_blank" rel="noopener noreferrer">Open (60 s)</a>` : `<button class="btn s" style="padding:8px 12px" data-s11="adoc|${d.id}">View</button>`}</div>`).join("") || '<p class="muted">No documents.</p>'}<p class="muted" style="font-size:12px;margin-top:8px">Each view is recorded in the audit log.</p></div>
    <div class="card"><h3>Decision</h3><div class="cta">${acts}${pub}</div></div>`;
  }
  const seg = [["pending", "Pending"], ["more_info", "More info"], ["approved", "Approved"], ["rejected", "Rejected"], ["suspended", "Suspended"], ["revoked", "Revoked"], ["all", "All"]].map(([v, l]) => `<button class="${A.filter === v ? "on" : ""}" data-s11="afilter|${v}">${l}</button>`).join("");
  return `${note}<div class="seg" style="flex-wrap:wrap;margin-bottom:12px">${seg}</div>${A.list.map(s => `<button class="item card" style="margin-bottom:8px" data-s11="aopen|${s.id}">${avatar(s.display_name, "", s.avatar_url)}<div class="t"><b><span class="nm">${esc(s.display_name)}</span></b><span>${esc(s.category)} · ${s.documents} doc(s) · ${esc(s.owner_username)}</span></div><span class="pill">${PRO_LABEL[s.status] || s.status}</span></button>`).join("") || '<p class="muted">Nothing here.</p>'}`;
}
async function s11act(a, id) {
  const A = proS.admin; proS.note = ""; A.note = "";
  if (a === "new") proS.form = proBlank();
  else if (a === "cancel") { proS.form = null; }
  else if (a === "resubmit") {
    const p = proS.me.profile; proS.form = { name: p.display_name, handle: p.handle, category: p.category, bio: p.bio || "", location: p.location || "", website: p.website || "", portfolio: p.portfolio_url || "", contact: p.contact_info || "", services: (p.services || []).join(", "), evidence: "", kind: "identity" };
  }
  else if (a === "submit") return proSubmit();
  else if (a === "adddoc") {
    const files = proFiles("pd-files").slice(0, 6), app = proS.me && proS.me.application;
    if (!files.length || !app) { proS.note = "Choose a file first."; return render(); }
    const bad = files.find(x => !PRO_DOC_OK(x)); if (bad) { proS.note = bad.name + " can’t be used. Use PDF, JPG, PNG or WebP up to 10 MB."; return render(); }
    const kind = proVal("pd-kind") || "other", failed = await proUpload(app.id, files, kind); await loadPro();
    proS.note = failed ? failed + " file(s) didn’t upload. Please try again." : "Documents uploaded.";
  }
  else if (!isAdmin()) return;
  else if (a === "aback") { A.sel = null; await loadProAdmin(); }
  else if (a.startsWith("afilter|")) { A.filter = a.split("|")[1]; A.sel = null; await loadProAdmin(); }
  else if (a.startsWith("aopen|")) await proAdminOpen(a.split("|")[1]);
  else if (a.startsWith("adoc|")) {
    try {
      const tok = (await client().auth.getSession()).data.session.access_token;
      const r = await fetch(config.supabaseUrl + "/functions/v1/pro-docs", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok, apikey: config.supabaseAnonKey }, body: JSON.stringify({ action: "view", document_id: a.split("|")[1] }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.url) A.doc = { id: a.split("|")[1], url: j.url }; else A.note = j.error || j.message || "Couldn’t open the document (code " + r.status + ").";
    } catch (e) { A.note = "Network problem. Please try again."; }
  }
  else if (a.startsWith("adec|")) {
    const d = a.split("|")[1], need = d !== "approve", msg = prompt(need ? "Message to the applicant (required):" : "Message to the applicant (optional):");
    if (msg === null) return; if (!confirm("Confirm: " + d.replace("_", " ") + "?")) return;
    const { error } = await client().rpc("admin_pro_decide", { p_app: A.sel.application_id, p_decision: d, p_note: msg || "" });
    if (error) A.note = error.message; else { flash("Decision saved", "The applicant has been notified."); await loadProAdmin(); await proAdminOpen(A.sel.id); }
  }
  else if (a.startsWith("aset|")) {
    const act = a.split("|")[1], why = prompt("Reason (required, shown to the user):"); if (why === null) return; if (!confirm("Confirm: " + act.replace("_", " ") + "?")) return;
    const { error } = await client().rpc("admin_pro_set_status", { p_pro: A.sel.id, p_action: act, p_reason: why });
    if (error) A.note = error.message; else { flash("Saved", "The change is recorded in the audit log."); await loadProAdmin(); await proAdminOpen(A.sel.id); }
  }
  render();
}
