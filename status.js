/* Shigo Status (Phase 8): 24-hour text, photo and video statuses, a strip above the chat list, a full-screen viewer, reactions, replies through messaging. */
const stS = { uid: null, groups: [], mine: [], loaded: false, stamp: 0, loading: false, v: null, comp: null };
const ST_BG = ["linear-gradient(135deg,#2f5bff,#1b3ed1)", "linear-gradient(135deg,#e11d2e,#8f0f1a)", "linear-gradient(135deg,#0f9d58,#0b6b3d)", "linear-gradient(135deg,#8e44ad,#5b2c83)", "linear-gradient(135deg,#f59e0b,#b45309)", "linear-gradient(135deg,#0ea5e9,#0369a1)", "linear-gradient(135deg,#ec4899,#9d174d)", "linear-gradient(135deg,#374151,#111827)"];
const ST_EMO = ["❤️", "😂", "😮", "😢", "👍", "🙏", "🔥"];
const stCache = new Map();
async function stUrl(path) {
  const hit = stCache.get(path);
  if (hit && hit.exp > Date.now()) {
    return hit.url;
  }
  try {
    const { data, error } = await client()
      .storage
      .from("status-media")
      .createSignedUrl(path, 3600);
    if (error) {
      console.error("SHIGO STATUS MEDIA ERROR:", {
        message: error.message,
        statusCode: error.statusCode,
        error,
        path
      });
      alert(`SHIGO STATUS MEDIA ERROR:
Message: ${error.message || String(error)}
Status code: ${error.statusCode ?? "unknown"}
Path: ${path}`);
      return "";
    }
    if (!data || !data.signedUrl) {
      console.error("SHIGO STATUS: No signed URL returned.", {
        path,
        data
      });
      alert(`SHIGO STATUS: No signed URL was returned.
Path: ${path}`);
      return "";
    }
    stCache.set(path, {
      url: data.signedUrl,
      exp: Date.now() + 3300e3
    });
    return data.signedUrl;
  } catch (err) {
    const message = err?.message || String(err);
    console.error("SHIGO STATUS SIGNED URL EXCEPTION:", {
      message,
      path,
      error: err
    });
    alert(`SHIGO STATUS SIGNED URL EXCEPTION:
${message}`);
    return "";
  }
}
(function () {
  const css = document.createElement("style");
  css.textContent = `.ststrip{display:flex;gap:14px;overflow-x:auto;padding:4px 16px 12px;scrollbar-width:none;-webkit-overflow-scrolling:touch}.ststrip::-webkit-scrollbar{display:none}
.st-it{display:flex;flex-direction:column;align-items:center;gap:5px;flex:none;width:68px}
.st-ring{position:relative;width:62px;height:62px;border-radius:50%;display:grid;place-items:center;padding:3px;background:var(--surface2);transition:transform .2s cubic-bezier(.34,1.56,.64,1)}
.st-it:active .st-ring{transform:scale(.93)}
.st-ring .av{width:54px;height:54px;border:2px solid var(--bg)}
.st-ring.on{background:linear-gradient(135deg,#2f5bff,#7b5cff 55%,#2f5bff)}.st-ring.on.pro{background:linear-gradient(135deg,#e11d2e,#ff6a3d)}
.st-ring.seen{background:rgba(127,127,127,.45)}
.st-plus{position:absolute;right:-2px;bottom:-2px;width:22px;height:22px;border-radius:50%;background:linear-gradient(135deg,#2f5bff,#1b3ed1);color:#fff;font-style:normal;font-weight:800;display:grid;place-items:center;font-size:15px;border:2px solid var(--bg);line-height:1}
.st-nm{font-size:11.5px;font-weight:600;max-width:68px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#stview,#stcomp{position:fixed;left:0;right:0;top:var(--appTop,0px);height:var(--appH,100%);z-index:80;background:#000;color:#fff;display:flex;flex-direction:column;animation:stin .22s ease-out}
@keyframes stin{from{opacity:0;transform:scale(.97)}}
.stv-bars{display:flex;gap:4px;padding:calc(env(safe-area-inset-top,0px) + 10px) 12px 6px;z-index:2}
.stv-seg{flex:1;height:3px;border-radius:3px;background:rgba(255,255,255,.35);overflow:hidden}.stv-seg i{display:block;height:100%;width:0;background:#fff}.stv-seg.done i{width:100%}
.stv-top{display:flex;align-items:center;gap:10px;padding:4px 12px 8px;z-index:2}.stv-top .who{flex:1;min-width:0;font-weight:700;font-size:14px}.stv-top small{opacity:.75;font-weight:500;display:block}
.stv-x{width:40px;height:40px;border-radius:50%;background:rgba(255,255,255,.16);color:#fff;font-size:20px;display:grid;place-items:center}
.stv-body{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 14px;touch-action:manipulation;user-select:none;-webkit-user-select:none}
.stv-body img,.stv-body video{max-width:100%;max-height:100%;object-fit:contain;border-radius:14px}
.stv-text{font-size:26px;font-weight:800;text-align:center;line-height:1.25;word-break:break-word;padding:20px;max-height:100%;overflow:auto}
.stv-cap{margin-top:10px;text-align:center;font-size:15px;max-width:100%;word-break:break-word}
.stv-bot{padding:8px 12px calc(env(safe-area-inset-bottom,0px) + 10px);z-index:2}
.stv-emo{display:flex;justify-content:center;gap:6px;margin-bottom:8px}.stv-emo button{font-size:24px;width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,.12);transition:transform .2s cubic-bezier(.34,1.56,.64,1)}.stv-emo button:active{transform:scale(1.2)}.stv-emo button.on{background:rgba(255,255,255,.34)}
.stv-rep{display:flex;gap:8px}.stv-rep input{flex:1;min-width:0;border-radius:22px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.28);color:#fff}.stv-rep input::placeholder{color:rgba(255,255,255,.7)}
.stv-mine{display:flex;gap:10px;justify-content:center}.stv-mine button{padding:10px 18px;border-radius:16px;background:rgba(255,255,255,.16);color:#fff;font-weight:700}
.stv-sheet{position:absolute;left:0;right:0;bottom:0;max-height:70%;overflow:auto;background:rgba(22,26,34,.96);border-radius:22px 22px 0 0;padding:14px 16px calc(env(safe-area-inset-bottom,0px) + 14px);z-index:5}
.stv-sheet .row{display:flex;align-items:center;gap:10px;margin:10px 0}.stv-sheet .row b{flex:1}
.stc-panel{flex:1;overflow:auto;background:var(--bg);color:var(--text);padding:calc(env(safe-area-inset-top,0px) + 8px) 16px calc(env(safe-area-inset-bottom,0px) + 16px)}
.stc-prev{border-radius:20px;min-height:220px;display:grid;place-items:center;padding:12px;margin:10px 0}.stc-prev textarea{background:transparent;border:0;color:#fff;font-size:24px;font-weight:800;text-align:center;width:100%;min-height:180px;resize:none}.stc-prev textarea::placeholder{color:rgba(255,255,255,.7)}
.stc-prev img,.stc-prev video{max-width:100%;max-height:300px;border-radius:14px}
.stc-sw{display:flex;gap:8px;margin-bottom:6px}.stc-sw button{width:34px;height:34px;border-radius:50%;border:2px solid transparent}.stc-sw button.on{border-color:var(--text)}`;
  document.head.appendChild(css);
})();
const stName = () => ((state.profile && state.profile.full_name) || "You");
const stProMode = () => typeof proS !== "undefined" && proS.mode === "professional";
function statusStrip() {
  const me = state.profile || {}, mine = stS.mine || [];
  const my = `<button class="st-it" data-st="${mine.length ? "mine" : "new"}" aria-label="My status"><span class="st-ring ${mine.length ? "on" : ""}">${avatar(stName(), "", me.avatar_url)}${mine.length ? "" : '<i class="st-plus">+</i>'}</span><span class="st-nm">My status</span></button>`;
  const gs = (stS.groups || []).map((g, i) => `<button class="st-it" data-st="open|${i}" aria-label="${esc(g.name)} status"><span class="st-ring ${g.all_seen ? "seen" : "on"}${g.is_pro ? " pro" : ""}">${avatar(g.name, "", g.avatar_url)}</span><span class="st-nm">${esc(String(g.name || "").split(" ")[0])}</span></button>`).join("");
  return `<div class="ststrip" id="ststrip" role="list" aria-label="Status">${my}${gs}</div>`;
}
function paintStrip() { const s = document.getElementById("ststrip"); if (s) s.outerHTML = statusStrip(); }
async function loadStatus() {
  if (stS.loading || !state.session) return; stS.loading = true;
  const [f, m] = await Promise.all([client().rpc("status_feed"), client().rpc("status_mine")]);
  stS.loading = false; stS.stamp = Date.now(); stS.loaded = true;
  if (!f.error && f.data) stS.groups = f.data;
  if (!m.error && m.data) {
    stS.mine = m.data.active || []; const ex = m.data.expired || [];
    if (ex.length) client().storage.from("status-media").remove(ex).then(r => { if (!r.error) client().rpc("status_purge_done", { p_paths: ex }); });
  }
  paintStrip();
}
function statusAfter() {
  if (!document.getElementById("ststrip") || !state.session) return;
  if (stS.uid !== state.session.user.id) { stS.uid = state.session.user.id; stS.groups = []; stS.mine = []; stS.loaded = false; }
  if (!stS.loaded || Date.now() - stS.stamp > 60000) loadStatus();
}
/* ---------- viewer ---------- */
function stEl() {
  let o = document.getElementById("stview");
  if (!o) {
    o = document.createElement("div"); o.id = "stview"; document.body.appendChild(o);
    o.addEventListener("pointerdown", e => { const V = stS.v; if (!V || e.target.closest("a,button,input,.stv-sheet")) return; V.down = { t: Date.now() }; V.paused = true; const v = o.querySelector("video"); if (v) v.pause(); });
    const up = e => { const V = stS.v; if (!V || !V.down) return; const d = V.down; V.down = null; V.paused = false; const v = o.querySelector("video"); if (v) v.play().catch(() => {}); if (e.type === "pointerup" && Date.now() - d.t < 250) (e.clientX < innerWidth * .3 ? stPrev : stNext)(); };
    o.addEventListener("pointerup", up); o.addEventListener("pointercancel", up);
    o.addEventListener("focusin", e => { if (stS.v && e.target.id === "stin") stS.v.paused = true; });
    o.addEventListener("focusout", e => { if (stS.v && e.target.id === "stin") stS.v.paused = false; });
  }
  return o;
}
function stOpen(groups, gi) { stS.v = { groups, gi, ii: 0, paused: false, timer: null, token: 0 }; const g = groups[gi], first = g.items.findIndex(i => !i.seen); stS.v.ii = g.mine || first < 0 ? 0 : first; stEl(); stShow(); }
function stClose() { const V = stS.v; if (V) clearInterval(V.timer); stS.v = null; const o = document.getElementById("stview"); if (o) o.remove(); paintStrip(); }
function stNext() { const V = stS.v; if (!V) return; const g = V.groups[V.gi]; if (V.ii < g.items.length - 1) { V.ii++; return stShow(); } if (V.gi < V.groups.length - 1) { V.gi++; V.ii = 0; return stShow(); } stClose(); }
function stPrev() { const V = stS.v; if (!V) return; if (V.ii > 0) { V.ii--; return stShow(); } if (V.gi > 0) { V.gi--; V.ii = V.groups[V.gi].items.length - 1; return stShow(); } stShow(); }
async function stShow() {
  const V = stS.v; if (!V) return; const g = V.groups[V.gi], it = g.items[V.ii]; if (!it) return stClose();
  clearInterval(V.timer); const tok = ++V.token; V.elapsed = 0; V.dur = it.kind === "video" ? Math.max(1, it.duration_s || 30) * 1000 : 5000;
  const url = it.media_path ? await stUrl(it.media_path) : ""; if (stS.v !== V || V.token !== tok) return;
  const mine = !!g.mine, pro = mine ? it.is_pro : g.is_pro, o = stEl();
  const bars = g.items.map((_, i) => `<div class="stv-seg ${i < V.ii ? "done" : ""}"><i id="stb${i}"></i></div>`).join("");
  const media = it.kind === "text" ? `<div class="stv-text">${linkify(it.body)}</div>` : !url ? `<p>Media is no longer available.</p>` : it.kind === "photo" ? `<img src="${esc(url)}" alt="">` : `<video src="${esc(url)}" playsinline autoplay></video>`;
  const cap = it.kind !== "text" && it.body ? `<div class="stv-cap">${linkify(it.body)}</div>` : "";
  let host = ""; try { host = it.link_url ? new URL(it.link_url).hostname : ""; } catch (e) {}
  const lnk = host ? `<a class="fp-link" href="${esc(it.link_url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(host)}</a>` : "";
  const bot = mine ? `<div class="stv-mine"><button data-st="viewers">👁 ${fmtCount ? fmtCount(it.views || 0) : it.views || 0}${it.reactions ? " · " + it.reactions + " ❤️" : ""}</button><button data-st="del">Delete</button></div>`
    : `<div class="stv-emo">${ST_EMO.map(e => `<button data-st="react|${e}" class="${it.my_reaction === e ? "on" : ""}" aria-label="React ${e}">${e}</button>`).join("")}</div>${pro ? "" : `<div class="stv-rep"><input type="text" id="stin" maxlength="500" placeholder="Reply to ${esc(String(g.name || "").split(" ")[0])}" aria-label="Reply"><button class="btn p" data-st="send" style="padding:10px 16px">Send</button></div>`}`;
  o.innerHTML = `<div class="stv-bars">${bars}</div><div class="stv-top">${avatar(g.name, "sm", g.avatar_url)}<div class="who">${esc(mine ? "My status" : g.name)}${pro ? bd("pro") : ""}<small>${ago(it.created_at)}${mine && it.audience ? " · " + ({ friends: "Mutual friends", contacts: "My contacts", followers: "Followers" }[it.audience] || "") : ""}</small></div>${mine ? "" : `<button class="stv-x" data-st="rep" aria-label="Report status">⚑</button>`}<button class="stv-x" data-st="close" aria-label="Close">✕</button></div>
  <div class="stv-body" id="stbody" style="${it.kind === "text" ? "background:" + ST_BG[it.bg || 0] + ";margin:0 10px;border-radius:22px" : ""}">${media}${cap}${lnk}</div><div class="stv-bot">${bot}</div>`;
  if (!mine && !it.seen) { it.seen = true; g.all_seen = g.items.every(x => x.seen); client().rpc("status_view", { p_id: it.id }); }
  const bar = document.getElementById("stb" + V.ii), vid = o.querySelector("video");
  if (vid) { vid.ontimeupdate = () => { if (bar && vid.duration) bar.style.width = (vid.currentTime / vid.duration * 100) + "%"; }; vid.onended = () => stNext(); vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); }); }
  else V.timer = setInterval(() => { if (V.paused) return; V.elapsed += 50; if (bar) bar.style.width = Math.min(100, V.elapsed / V.dur * 100) + "%"; if (V.elapsed >= V.dur) stNext(); }, 50);
}
async function stReply() {
  const V = stS.v; if (!V) return; const g = V.groups[V.gi], it = g.items[V.ii], i = document.getElementById("stin"), text = i ? i.value.trim() : "";
  if (!text || g.is_pro || g.mine) return;
  const { data: cid, error } = await client().rpc("start_direct_conversation", { other: g.user_id });
  if (error) return flash("Couldn’t send", "You may not be able to message this person.");
  const snip = it.kind === "text" ? "“" + it.body.slice(0, 60) + "”" : it.kind === "video" ? "video" : "photo";
  const r = await client().from("messages").insert({ id: crypto.randomUUID(), conversation_id: cid, sender_id: uid(), body: "↩ Status (" + snip + ")\n" + text });
  if (r.error) return flash("Couldn’t send", "Please try again.");
  i.value = ""; i.blur(); flash("Reply sent", "It’s in your chat with " + g.name + "."); if (typeof loadConvos === "function") { try { await loadConvos(); } catch (e) {} }
}
async function stViewers() {
  const V = stS.v; if (!V) return; V.paused = true; const it = V.groups[V.gi].items[V.ii], o = stEl();
  const { data } = await client().rpc("status_viewers", { p_id: it.id }); const L = data || [];
  const old = o.querySelector(".stv-sheet"); if (old) old.remove();
  o.insertAdjacentHTML("beforeend", `<div class="stv-sheet" role="dialog" aria-label="Viewers"><div class="row"><b>Viewed by ${L.length}</b><button class="stv-x" data-st="vclose" aria-label="Close">✕</button></div>${L.length ? L.map(u => `<div class="row">${avatar(u.name || u.username, "sm", u.avatar_url)}<b>${esc(u.name || u.username)}<br><small style="opacity:.7;font-weight:500">${ago(u.viewed_at)}</small></b><span style="font-size:22px">${u.emoji ? esc(u.emoji) : ""}</span></div>`).join("") : `<p style="opacity:.7">No views yet.</p>`}</div>`);
}
/* ---------- composer ---------- */
const stDuration = f => new Promise(res => { const v = document.createElement("video"), u = URL.createObjectURL(f); v.preload = "metadata"; v.onloadedmetadata = () => { URL.revokeObjectURL(u); res(isFinite(v.duration) ? v.duration : 0); }; v.onerror = () => { URL.revokeObjectURL(u); res(0); }; v.src = u; setTimeout(() => res(0), 8000); });
function stCompOpen() {
  const pro = stProMode(), can = !!(typeof proS !== "undefined" && proS.me && proS.me.can_publish);
  stS.comp = { type: "text", bg: 0, body: "", link: "", aud: pro ? "followers" : "friends", pro, blocked: pro && !can, file: null, url: "", dur: 0, note: "", busy: false };
  let o = document.getElementById("stcomp"); if (!o) { o = document.createElement("div"); o.id = "stcomp"; document.body.appendChild(o);
    o.addEventListener("input", e => { const C = stS.comp; if (!C) return; if (e.target.id === "stb") C.body = e.target.value; if (e.target.id === "stl") C.link = e.target.value; });
    o.addEventListener("change", e => { const C = stS.comp; if (!C) return; if (e.target.id === "sta") C.aud = e.target.value; if (e.target.id === "stf") stPick(e.target.files && e.target.files[0]); }); }
  stCompPaint();
}
function stCompPaint() {
  const C = stS.comp, o = document.getElementById("stcomp"); if (!C || !o) return;
  const media = C.type === "media";
  const prev = media ? (C.url ? (C.file && /^video\//.test(C.file.type) ? `<video src="${esc(C.url)}" controls playsinline></video>` : `<img src="${esc(C.url)}" alt="">`) : `<span class="muted">Choose a picture or a short MP4 video</span>`) : `<textarea id="stb" maxlength="500" placeholder="Type a status" aria-label="Status text">${esc(C.body)}</textarea>`;
  o.innerHTML = `<div class="stc-panel"><div style="display:flex;align-items:center;justify-content:space-between"><button class="btn s" data-st="cclose">Cancel</button><b>New status</b><span style="width:70px"></span></div>
  <div class="seg glassseg" style="margin:12px 0" role="group" aria-label="Type"><button class="${!media ? "on" : ""}" data-st="ctype|text">Text</button><button class="${media ? "on" : ""}" data-st="ctype|media">Photo / Video</button></div>
  <div class="stc-prev" style="background:${media ? "var(--surface2)" : ST_BG[C.bg]}">${prev}</div>
  ${media ? `<input id="stf" type="file" accept="image/*,video/mp4"><label for="stb">Caption (optional)</label><textarea id="stb" maxlength="500">${esc(C.body)}</textarea>` : `<div class="stc-sw">${ST_BG.map((b, i) => `<button class="${C.bg === i ? "on" : ""}" style="background:${b}" data-st="cbg|${i}" aria-label="Colour ${i + 1}"></button>`).join("")}</div>`}
  <label for="stl">Link (optional, starts with https://)</label><input id="stl" type="text" autocapitalize="none" value="${esc(C.link)}" placeholder="https://">
  <label for="sta">Who can see it</label><select id="sta">${C.pro ? `<option value="followers" selected>My followers</option>` : `<option value="friends" ${C.aud === "friends" ? "selected" : ""}>Mutual friends</option><option value="contacts" ${C.aud === "contacts" ? "selected" : ""}>People in my contacts</option>`}</select>
  <p class="muted" style="font-size:12.5px;margin:8px 0">${C.pro ? "Posting as your professional identity." : "Posting as you."} Disappears after 24 hours. Videos: MP4, up to 30 seconds and 25 MB.</p>
  ${C.blocked ? `<div class="banner">Your Professional plan isn’t active. Renew it or switch to Personal mode to post a status.</div>` : ""}${C.note ? `<div class="banner" role="alert">${esc(C.note)}</div>` : ""}
  <button class="btn p" style="width:100%;margin-top:8px" data-st="cpub" ${C.busy || C.blocked ? "disabled" : ""}>${C.busy ? "Posting…" : "Post status"}</button></div>`;
}
async function stPick(file) {
  const C = stS.comp; if (!C) return; C.note = ""; C.file = null; C.dur = 0; C.url = "";
  if (!file) return stCompPaint();
  if (/^image\//.test(file.type)) { if (!okImg(file)) C.note = "Choose a JPEG, PNG or WebP picture under 15 MB."; else { C.file = file; C.url = URL.createObjectURL(file); } }
  else if (file.type === "video/mp4") {
    if (file.size > 25 * 1024 * 1024) C.note = "That video is over 25 MB. Choose a shorter or smaller one.";
    else { const d = await stDuration(file); if (!d) C.note = "This video can’t be played in the app. Please choose an MP4 (H.264) video."; else if (d > 30.4) C.note = "Status videos can be up to 30 seconds. This one is " + Math.round(d) + " seconds."; else { C.file = file; C.dur = d; C.url = URL.createObjectURL(file); } }
  } else C.note = /video|quicktime/.test(file.type) ? "That video format isn’t supported yet. Please choose an MP4 video (on iPhone: Settings → Camera → Formats → Most Compatible)." : "Choose a picture or an MP4 video.";
  stCompPaint();
}
async function stPublish() {
  const C = stS.comp; if (!C || C.busy || C.blocked) return; C.note = "";
  const body = (document.getElementById("stb") || {}).value || C.body, link = ((document.getElementById("stl") || {}).value || C.link).trim(); C.body = body; C.link = link;
  const isVid = C.file && /^video\//.test(C.file.type), kind = C.type === "text" ? "text" : isVid ? "video" : "photo";
  if (kind === "text" && !body.trim()) { C.note = "Write something first."; return stCompPaint(); }
  if (kind !== "text" && !C.file) { C.note = "Choose a picture or an MP4 video first."; return stCompPaint(); }
  if (link && !/^https:\/\/\S{3,300}$/i.test(link)) { C.note = "Links must start with https://"; return stCompPaint(); }
  C.busy = true; stCompPaint();
  try {
    let path = null;
    if (kind !== "text") {
      const blob = isVid ? C.file : await resizeImage(C.file, 1280, .82); path = `${uid()}/${crypto.randomUUID()}.${isVid ? "mp4" : "jpg"}`;
      const up = await client().storage.from("status-media").upload(path, blob, { contentType: isVid ? "video/mp4" : "image/jpeg", cacheControl: "3600" }); if (up.error) throw up.error;
    }
    const { error } = await client().rpc("status_post", { p_kind: kind, p_body: body, p_bg: C.bg, p_link: link, p_media: path, p_duration: isVid ? C.dur : null, p_audience: C.aud, p_as_pro: C.pro });
    if (error) throw new Error(error.message);
    stCompClose(); flash("Status posted", "It will disappear in 24 hours."); await loadStatus();
  } catch (e) { C.busy = false; C.note = "Couldn’t post: " + (e.message || "error"); stCompPaint(); }
}
function stCompClose() { const C = stS.comp; if (C && C.url) { try { URL.revokeObjectURL(C.url); } catch (e) {} } stS.comp = null; const o = document.getElementById("stcomp"); if (o) o.remove(); }
async function stAct(a) {
  const [k, x] = a.split("|"), V = stS.v;
  if (k === "new") return stCompOpen();
  if (k === "cclose") return stCompClose();
  if (k === "ctype") { const C = stS.comp; if (!C) return; C.type = x; C.note = ""; return stCompPaint(); }
  if (k === "cbg") { stS.comp.bg = Number(x) || 0; return stCompPaint(); }
  if (k === "cpub") return stPublish();
  if (k === "mine") return stOpen([{ mine: true, name: "My status", avatar_url: (state.profile || {}).avatar_url, items: stS.mine }], 0);
  if (k === "open") return stOpen(stS.groups, Number(x));
  if (k === "close") return stClose();
  if (k === "vclose") { const s = document.querySelector("#stview .stv-sheet"); if (s) s.remove(); if (V) V.paused = false; return; }
  if (k === "viewers") return stViewers();
  if (k === "send") return stReply();
  if (k === "rep" && V) return modReportOpen("status", V.groups[V.gi].items[V.ii].id);
  if (k === "react" && V) {
    const it = V.groups[V.gi].items[V.ii], off = it.my_reaction === x, prev = it.my_reaction; it.my_reaction = off ? null : x;
    document.querySelectorAll(".stv-emo button").forEach(b => b.classList.toggle("on", b.dataset.st === "react|" + it.my_reaction));
    const { error } = await client().rpc("status_react", { p_id: it.id, p_emoji: off ? null : x });
    if (error) { it.my_reaction = prev; document.querySelectorAll(".stv-emo button").forEach(b => b.classList.toggle("on", b.dataset.st === "react|" + prev)); flash("Couldn’t react", error.message); }
    return;
  }
  if (k === "del" && V) {
    if (!confirm("Delete this status?")) return; const g = V.groups[V.gi], it = g.items[V.ii];
    const { error } = await client().rpc("status_delete", { p_id: it.id }); if (error) return flash("Couldn’t delete", error.message);
    if (it.media_path) { client().storage.from("status-media").remove([it.media_path]); }
    g.items.splice(V.ii, 1); stS.mine = stS.mine.filter(s => s.id !== it.id); if (!g.items.length) return stClose(); if (V.ii >= g.items.length) V.ii = g.items.length - 1; return stShow();
  }
}
