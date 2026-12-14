/* Shigo Feed (Phase 7): professional posts, likes, comments, saves, shares, follows and professional pages.
   Loaded after professional.js; shares the main script's helpers (client, uid, esc, bar, ic, avatar, render, flash, linkify, resizeImage, okImg, ago, bd, badges, isAdmin ...). */
const FEED_KINDS = { text: "Update", image: "Photo post", product: "Product showcase", service: "Service showcase", announcement: "Announcement", portfolio: "Portfolio", update: "Professional update" };
const feedS = { tab: "all", tag: "", posts: [], more: true, loading: false, loaded: false, compose: null, busy: "", note: "", profile: null, seen: new Set(), sheet: null };
let feedIO = null;
const feedMod = () => typeof modHas === "function" ? modHas("feed.moderate") : isAdmin();
const feedUrl = p => config.supabaseUrl + "/storage/v1/object/public/feed-media/" + p;
const feedCan = () => typeof proS !== "undefined" && proS.mode === "professional" && !!(proS.me && proS.me.can_publish);
const feedVal = i => (document.getElementById(i) || {}).value || "";
const feedFiles = i => [...(((document.getElementById(i) || {}).files) || [])];
const fmtCount = n => { n = Number(n) || 0; return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K" : String(n); };
const feedNote = () => feedS.note ? `<div class="banner" style="margin:0 0 12px" role="status">${esc(feedS.note)}</div>` : "";
const FI = {
  heart: '<svg viewBox="0 0 24 24"><path d="M20.8 5.6a5 5 0 0 0-7.1 0L12 7.3l-1.7-1.7a5 5 0 0 0-7.1 7.1L12 21l8.8-8.3a5 5 0 0 0 0-7.1z"/></svg>',
  comment: '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'
};
(function () {
  const css = document.createElement("style");
  css.textContent = `.feedpost{padding:14px;margin-bottom:12px}
.fp-h{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.fp-who{display:flex;align-items:center;gap:10px;min-width:0;flex:1;text-align:left}
.fp-who .nm{display:block;min-width:0}.fp-who small{font-weight:500}
.fp-follow{padding:7px 14px;border-radius:12px;font-weight:700;font-size:13px;border:1px solid var(--glass-line);background:linear-gradient(180deg,rgba(255,255,255,.2),rgba(255,255,255,.04)),var(--glass);box-shadow:inset 0 1px 0 rgba(255,255,255,.5);transition:transform .2s cubic-bezier(.34,1.56,.64,1)}
.fp-follow:active{transform:scale(.94)}.fp-follow.on{color:var(--muted)}
.fp-body{white-space:pre-wrap;word-break:break-word;margin:2px 0 10px}
.fp-tag{color:var(--brand);font-weight:700}
.fp-img{display:block;width:100%;max-height:420px;object-fit:cover;border-radius:16px;margin-top:8px;background:rgba(127,127,127,.15)}
.fp-grid{display:grid;gap:6px;grid-template-columns:1fr 1fr}.fp-grid .fp-img{max-height:220px;margin-top:0}.fp-one .fp-img{margin-top:0}
.fp-link{display:inline-block;margin-top:8px;padding:7px 12px;border-radius:12px;background:var(--surface2);font-size:13px;font-weight:700;color:var(--brand);word-break:break-all}
.fp-bar{display:flex;align-items:center;gap:4px;margin-top:10px;flex-wrap:wrap}
.fa{display:inline-flex;align-items:center;gap:6px;padding:8px 10px;border-radius:12px;color:var(--muted);font-weight:700;font-size:13px;transition:transform .2s cubic-bezier(.34,1.56,.64,1),color .2s}
.fa svg{width:20px;height:20px}.fa:active{transform:scale(.9)}.fa.on{color:#e11d2e}.fa.on svg{fill:currentColor}.fa.sv.on{color:var(--brand)}.fa.views{margin-left:auto;cursor:default}
.fab{position:fixed;right:18px;bottom:calc(env(safe-area-inset-bottom,0px) + 94px);z-index:25;display:inline-flex;align-items:center;gap:8px;padding:0 20px;min-height:50px;border-radius:26px;color:#fff;font-weight:800;border:1px solid rgba(255,255,255,.35);background:radial-gradient(circle at 25% 0%,rgba(255,255,255,.4),rgba(255,255,255,0) 55%),linear-gradient(135deg,#e11d2e,#8f0f1a);box-shadow:0 10px 26px rgba(225,29,46,.4),inset 0 1px 1px rgba(255,255,255,.7);transition:transform .2s cubic-bezier(.34,1.56,.64,1)}
.fab svg{width:18px;height:18px}.fab:active{transform:scale(.94)}
.pp-cover{height:130px;border-radius:20px;background:linear-gradient(135deg,rgba(225,29,46,.55),rgba(47,91,255,.5));background-size:cover;background-position:center}
.pp-id{display:flex;align-items:flex-end;gap:12px;margin:-34px 14px 10px}.pp-id .av{border:3px solid var(--bg)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.chip{padding:5px 11px;border-radius:99px;background:var(--surface2);font-size:12.5px;font-weight:700}
#csheet{position:fixed;left:0;right:0;top:var(--appTop,0px);height:var(--appH,100%);z-index:70;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center}
.cs-panel{width:100%;max-width:560px;max-height:calc(var(--appH,100dvh) * .84);display:flex;flex-direction:column;border-radius:26px 26px 0 0;border:1px solid var(--glass-line);border-bottom:0;background:linear-gradient(180deg,rgba(255,255,255,.2),rgba(255,255,255,.04)),var(--glass);-webkit-backdrop-filter:blur(26px) saturate(190%);backdrop-filter:blur(26px) saturate(190%);box-shadow:0 -12px 40px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.5);animation:csup .28s cubic-bezier(.2,.9,.3,1)}
@keyframes csup{from{transform:translateY(48px);opacity:0}}
.cs-h{display:flex;align-items:center;justify-content:space-between;padding:14px 18px 8px}.cs-h b{font-size:16px}
.cs-list{overflow:auto;padding:0 18px;flex:1;min-height:120px}
.fc{display:flex;gap:10px;margin:10px 0}.fc-r{margin-left:42px}.fc-b{min-width:0;flex:1}.fc-b p{margin:2px 0;white-space:pre-wrap;word-break:break-word}
.fc-a{display:flex;gap:12px}.fc-a button{font-size:12.5px;font-weight:700;color:var(--muted)}
.cs-in{display:flex;gap:8px;align-items:center;padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--glass-line)}
.cs-in input[type=text]{flex:1;min-width:0;border-radius:20px}.cs-chip{padding:6px 18px;font-size:12.5px;color:var(--muted);display:flex;justify-content:space-between}`;
  document.head.appendChild(css);
})();

async function loadFeed(reset) {
  if (feedS.loading) return; feedS.loading = true;
  if (reset) { feedS.posts = []; feedS.more = true; }
  let q = client().from("feed_view").select("*").order("created_at", { ascending: false }).limit(10);
  if (feedS.tab === "following") q = q.eq("following", true);
  if (feedS.tag) q = q.contains("hashtags", [feedS.tag]);
  const last = feedS.posts[feedS.posts.length - 1]; if (last) q = q.lt("created_at", last.created_at);
  const { data, error } = await q; feedS.loading = false;
  if (error) { feedS.note = error.message; return; }
  feedS.posts = feedS.posts.concat(data || []); feedS.more = (data || []).length === 10;
}
function feedText(body) { return linkify(body).replace(/(^|[\s>])#([A-Za-z0-9_]{2,30})/g, '$1<button class="fp-tag" data-s12="tag|$2">#$2</button>'); }
function postHtml(p) {
  const act = (a, svg, n, on, label, cls = "") => `<button class="fa ${cls}${on ? " on" : ""}" data-s12="${a}" aria-label="${label}" aria-pressed="${!!on}">${svg}<span>${n === null ? "" : fmtCount(n)}</span></button>`;
  const m = p.media_paths || [], imgs = m.length ? `<div class="${m.length > 1 ? "fp-grid" : "fp-one"}">${m.map(x => `<img class="pic fp-img" loading="lazy" decoding="async" src="${esc(feedUrl(x))}" alt="">`).join("")}</div>` : "";
  let host = ""; try { host = p.link_url ? new URL(p.link_url).hostname : ""; } catch (e) {}
  const right = p.mine ? `<button class="fp-follow" data-s12="del|${p.id}">Delete</button>` : `<button class="fp-follow${p.following ? " on" : ""}" data-s12="follow|${p.pro_id}|${p.following ? 0 : 1}">${p.following ? "Following" : "Follow"}</button>`;
  return `<div class="card feedpost" data-post="${p.id}"><div class="fp-h"><button class="fp-who" data-s12="prof|${esc(p.handle)}">${avatar(p.display_name, "sm", p.avatar_url)}<span class="nm"><b>${esc(p.display_name)}</b>${p.badge_active ? bd("pro") : ""}<br><small class="muted">${esc(p.category)} · ${ago(p.created_at)}${p.kind !== "text" && FEED_KINDS[p.kind] ? " · " + FEED_KINDS[p.kind] : ""}</small></span></button>${right}</div>
  ${p.body ? `<div class="fp-body">${feedText(p.body)}</div>` : ""}${imgs}${host ? `<a class="fp-link" href="${esc(p.link_url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(host)}</a>` : ""}
  <div class="fp-bar">${act("like|" + p.id + "|" + (p.liked ? 0 : 1), FI.heart, p.like_count, p.liked, "Like")}${act("comments|" + p.id, FI.comment, p.comment_count, false, "Comments")}${act("share|" + p.id, FI.share, p.share_count, false, "Share")}${act("save|" + p.id + "|" + (p.saved ? 0 : 1), FI.save, p.saved ? p.save_count : null, p.saved, "Save", "sv")}<span class="fa views" title="Views">${FI.eye}<span>${fmtCount(p.view_count)}</span></span>${feedMod() && !p.mine ? `<button class="fa" data-s12="del|${p.id}" aria-label="Remove post (moderator)" style="color:#e5484d">Remove</button>` : ""}<button class="fa" data-s12="report|${p.id}" aria-label="Report post">Report</button></div></div>`;
}
const feedListHtml = () => feedS.posts.length ? feedS.posts.map(postHtml).join("") + (feedS.more ? `<button class="btn s" style="width:100%;margin-bottom:90px" data-s12="more">${feedS.loading ? "Loading…" : "Load more"}</button>` : `<p class="muted" style="text-align:center;margin:10px 0 90px">You’re all caught up.</p>`) : `<div class="card empty" style="margin:0 auto"><h3>${feedS.loading || !feedS.loaded ? "Loading…" : feedS.tab === "following" ? "Nothing from people you follow yet" : feedS.tag ? "No posts with #" + esc(feedS.tag) : "No posts yet"}</h3>${feedS.tab === "following" ? "Follow professionals to see their posts here." : "Verified professionals will share their work here."}</div>`;
function paintFeed() { const l = document.getElementById("feedlist"); if (l) l.innerHTML = feedListHtml(); feedAfter(); }
function composeHtml() {
  const f = feedS.compose;
  return `<div class="page">${bar("New post", themeBtn())}<button class="btn s" data-s12="cancel" style="margin-bottom:12px">${ic("back")} Cancel</button>${feedNote()}<div class="card">
  <label for="fc-kind">Type</label><select id="fc-kind">${Object.entries(FEED_KINDS).map(([k, v]) => `<option value="${k}" ${f.kind === k ? "selected" : ""}>${v}</option>`).join("")}</select>
  <label for="fc-body">What do you want to share? (use #hashtags)</label><textarea id="fc-body" maxlength="2000" style="min-height:140px">${esc(f.body)}</textarea>
  <label for="fc-link">Link (optional, starts with https://)</label><input id="fc-link" type="text" autocapitalize="none" value="${esc(f.link)}" placeholder="https://">
  <label for="fc-img">Pictures (up to 4)</label><input id="fc-img" type="file" accept="image/*" multiple>
  <p class="muted" style="font-size:12.5px;margin-top:10px">Posting as your professional identity. Posts stay visible until you delete them or they are removed for breaking the rules. Reach is never guaranteed.</p>
  <button class="btn p" style="width:100%;margin-top:14px" data-s12="publish" ${feedS.busy ? "disabled" : ""}>${feedS.busy || "Post"}</button></div></div>`;
}
function proPageHtml() {
  const P = feedS.profile, d = P.data;
  if (!d) return `<div class="page">${bar("Professional", themeBtn())}<button class="btn s" data-s12="pback" style="margin-bottom:12px">${ic("back")} Back</button>${P.missing ? `<div class="card empty" style="margin:0 auto"><h3>Not available</h3>This professional page can’t be shown.</div>` : "<p class=\"muted\">Loading…</p>"}</div>`;
  const own = typeof proS !== "undefined" && proS.me && proS.me.profile && proS.me.profile.handle === d.handle;
  const a = (u, t) => u ? `<a class="fp-link" href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow" style="margin-right:6px">${t}</a>` : "";
  return `<div class="page" style="max-width:760px">${bar("Professional", themeBtn())}<button class="btn s" data-s12="pback" style="margin-bottom:12px">${ic("back")} Back</button>${feedNote()}
  <div class="pp-cover" ${d.cover_url ? `style="background-image:url('${esc(d.cover_url)}')"` : ""}></div>
  <div class="pp-id">${avatar(d.display_name, "lg", d.avatar_url)}<div style="min-width:0;padding-bottom:6px"><h2 style="font-size:20px">${esc(d.display_name)}${d.badge_active ? bd("pro") : ""}</h2><div class="muted" style="font-size:13px">@${esc(d.handle)} · ${esc(d.category)}${d.location ? " · " + esc(d.location) : ""}</div></div></div>
  <div class="card"><div style="display:flex;gap:18px;margin-bottom:10px"><span><b>${fmtCount(d.followers)}</b> <span class="muted">followers</span></span><span><b>${fmtCount(d.posts)}</b> <span class="muted">posts</span></span></div>
  ${d.bio ? `<p style="white-space:pre-wrap">${esc(d.bio)}</p>` : ""}${(d.services || []).length ? `<div class="chips">${d.services.map(s => `<span class="chip">${esc(s)}</span>`).join("")}</div>` : ""}
  <div style="margin-top:8px">${a(d.website, "Website")}${a(d.portfolio_url, "Portfolio")}</div>${d.contact_info ? `<p class="muted" style="margin-top:8px;font-size:13px">Contact: ${linkify(d.contact_info)}</p>` : ""}
  ${own ? "" : `<button class="btn ${d.following ? "s" : "p"}" style="margin-top:12px" data-s12="follow|${d.id}|${d.following ? 0 : 1}">${d.following ? "Following" : "Follow"}</button>`}</div>
  <h3 style="margin:14px 0 8px">Posts</h3><div id="feedlist">${P.posts.length ? P.posts.map(postHtml).join("") : `<p class="muted">${P.loadedPosts ? "No posts yet." : "Loading…"}</p>`}</div></div>`;
}
function viewFeed() {
  if (feedS.compose) return composeHtml();
  if (feedS.profile) return proPageHtml();
  const tabs = [["all", "For you"], ["following", "Following"]].map(([v, l]) => `<button class="${feedS.tab === v ? "on" : ""}" data-s12="tab|${v}">${l}</button>`).join("");
  return `<div class="page" id="feedbody" style="max-width:640px">${bar("Feed", themeBtn())}${feedNote()}<div class="seg glassseg" style="margin-bottom:12px" role="group" aria-label="Feed">${tabs}</div>${feedS.tag ? `<div class="banner" style="margin-bottom:12px">Showing #${esc(feedS.tag)} <button class="lnk" data-s12="tag|">Clear</button></div>` : ""}<div id="feedlist">${feedListHtml()}</div>${feedCan() ? `<button class="fab" data-s12="new" aria-label="New post">${FI.plus}Post</button>` : ""}</div>`;
}
async function feedBoot() {
  const d = window.__feedDeep; window.__feedDeep = null;
  if (d && d.startsWith("pp-")) { await feedOpenPro(d.slice(3)); return; }
  await loadFeed(true);
  if (d && d.startsWith("fp-")) { const { data } = await client().from("feed_view").select("*").eq("id", d.slice(3)).maybeSingle(); if (data) feedS.posts = [data, ...feedS.posts.filter(x => x.id !== data.id)]; }
  paintFeed();
}
function feedAfter() {
  const body = document.getElementById("feedbody"), pg = document.getElementById("feedlist"); if (!body && !pg) return;
  if (body && !feedS.loaded) { feedS.loaded = true; feedBoot(); }
  if (window.IntersectionObserver) {
    feedIO = feedIO || new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; const id = e.target.dataset.post; if (id && !feedS.seen.has(id)) { feedS.seen.add(id); client().rpc("feed_view_ping", { p_post: id }); } feedIO.unobserve(e.target); }), { threshold: .6 });
    document.querySelectorAll(".feedpost").forEach(n => feedIO.observe(n));
  }
}
async function feedOpenPro(handle) {
  feedS.profile = { data: null, posts: [], handle, missing: false, loadedPosts: false }; if (location.hash !== "#feed") location.hash = "feed"; else render();
  const { data } = await client().from("pro_page").select("*").eq("handle", handle).maybeSingle();
  if (!data) { feedS.profile.missing = true; return render(); }
  feedS.profile.data = data; render();
  if (!(typeof proS !== "undefined" && proS.me && proS.me.profile && proS.me.profile.handle === handle)) client().rpc("pro_profile_view", { p_handle: handle });
  const r = await client().from("feed_view").select("*").eq("pro_id", data.id).order("created_at", { ascending: false }).limit(20);
  feedS.profile.posts = r.data || []; feedS.profile.loadedPosts = true; render();
}
const feedAll = () => [...feedS.posts, ...(feedS.profile ? feedS.profile.posts : [])];
function feedPatch(id, fn) { feedAll().filter(p => p.id === id).forEach(fn); document.querySelectorAll(`[data-post="${id}"]`).forEach(n => { const p = feedAll().find(x => x.id === id); if (p) n.outerHTML = postHtml(p); }); }
async function feedPublish() {
  const f = { kind: feedVal("fc-kind") || "text", body: feedVal("fc-body"), link: feedVal("fc-link").trim() }, files = feedFiles("fc-img").slice(0, 4);
  feedS.compose = f; feedS.note = "";
  if (!f.body.trim() && !files.length) { feedS.note = "Write something or add a picture."; return render(); }
  if (f.link && !/^https:\/\/\S{3,300}$/i.test(f.link)) { feedS.note = "Links must start with https://"; return render(); }
  if (files.some(x => !okImg(x))) { feedS.note = "Pictures must be images under 15 MB."; return render(); }
  feedS.busy = "Publishing…"; render();
  try {
    const paths = [];
    for (const file of files) { const blob = await resizeImage(file, 1600, .82), path = `${uid()}/${crypto.randomUUID()}.jpg`, r = await client().storage.from("feed-media").upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000" }); if (r.error) throw r.error; paths.push(path); }
    const { error } = await client().rpc("feed_publish", { p_kind: f.kind, p_body: f.body, p_link: f.link, p_media: paths });
    if (error) throw new Error(error.message);
    feedS.compose = null; feedS.busy = ""; await loadFeed(true); feedS.note = "Posted.";
  } catch (e) { feedS.busy = ""; feedS.note = "Couldn’t post: " + (e.message || "error"); }
  render();
}
/* ---------- comments bottom sheet ---------- */
const feedCBadge = c => c.is_pro ? (c.badge_active ? bd("pro") : "") : badges({ id: c.user_id, badge: c.badge, verified_until: c.verified_until, pro_until: c.pro_until });
function sheetListHtml() {
  const S = feedS.sheet; if (!S.loaded) return `<p class="muted" style="padding:14px 0">Loading…</p>`;
  const top = S.list.filter(c => !c.parent_id), kids = id => S.list.filter(c => c.parent_id === id);
  const one = (c, r) => `<div class="fc${r ? " fc-r" : ""}">${avatar(c.name, "sm", c.avatar_url)}<div class="fc-b"><b>${esc(c.name)}</b>${feedCBadge(c)}<span class="muted" style="font-size:12px"> ${ago(c.created_at)}${c.edited_at ? " · edited" : ""}</span><p>${linkify(c.body)}</p><div class="fc-a">${r ? "" : `<button data-s12="creply|${c.id}">Reply</button>`}${c.mine ? `<button data-s12="cedit|${c.id}">Edit</button><button data-s12="cdel|${c.id}">Delete</button>` : `<button data-s12="crep|${c.id}">Report</button>${feedMod() ? `<button data-s12="cdel|${c.id}">Remove</button>` : ""}`}</div></div></div>`;
  return top.length ? top.map(c => one(c, false) + kids(c.id).map(k => one(k, true)).join("")).join("") : `<p class="muted" style="padding:14px 0">No comments yet. Start the conversation.</p>`;
}
function mountSheet() {
  let o = document.getElementById("csheet");
  if (!o) { o = document.createElement("div"); o.id = "csheet"; document.body.appendChild(o); o.addEventListener("click", e => { if (e.target === o) closeSheet(); }); }
  const pro = typeof proS !== "undefined" && proS.mode === "professional" && proS.me && proS.me.profile && proS.me.profile.verification_status === "approved";
  o.innerHTML = `<div class="cs-panel" role="dialog" aria-label="Comments"><div class="cs-h"><b>Comments</b><button class="icon-btn" data-s12="cclose" aria-label="Close">${ic("back")}</button></div><div class="cs-list" id="cslist"></div><div class="cs-chip" id="csreply" hidden></div>
  <div class="cs-in"><input type="text" id="csin" maxlength="1000" placeholder="Add a comment" aria-label="Comment">${pro ? `<label style="margin:0;display:flex;gap:4px;align-items:center;font-size:12px;font-weight:700"><input type="checkbox" id="csas" style="width:auto"> As pro</label>` : ""}<button class="btn p" style="padding:10px 16px" data-s12="csend">Send</button></div></div>`;
  paintSheet();
}
function paintSheet() {
  const S = feedS.sheet; if (!S) return; const l = document.getElementById("cslist"); if (l) l.innerHTML = sheetListHtml();
  const r = document.getElementById("csreply"); if (r) { const t = S.editing ? "Editing your comment" : S.reply ? "Replying to " + esc((S.list.find(c => c.id === S.reply) || {}).name || "comment") : ""; r.hidden = !t; r.innerHTML = t ? `<span>${t}</span><button data-s12="ccancel" class="lnk">Cancel</button>` : ""; }
}
async function loadSheet() { const S = feedS.sheet; const { data } = await client().rpc("feed_comments_list", { p_post: S.post }); if (feedS.sheet !== S) return; S.list = data || []; S.loaded = true; paintSheet(); }
function openSheet(postId) { feedS.sheet = { post: postId, list: [], loaded: false, reply: null, editing: null }; mountSheet(); loadSheet(); }
function closeSheet() { const o = document.getElementById("csheet"); if (o) o.remove(); feedS.sheet = null; }
async function s12act(a) {
  const [k, x, y] = a.split("|"), c = client(); feedS.note = "";
  if (k === "tab") { feedS.tab = x; await loadFeed(true); return render(); }
  if (k === "tag") { feedS.tag = x || ""; await loadFeed(true); return render(); }
  if (k === "more") { await loadFeed(false); return paintFeed(); }
  if (k === "like" || k === "save") {
    const on = y === "1", f = k === "like" ? ["liked", "like_count"] : ["saved", "save_count"];
    feedPatch(x, p => { p[f[0]] = on; p[f[1]] = Math.max(0, p[f[1]] + (on ? 1 : -1)); });
    const { error } = await c.rpc("feed_toggle", { p_kind: k, p_post: x, p_on: on });
    if (error) { feedPatch(x, p => { p[f[0]] = !on; p[f[1]] = Math.max(0, p[f[1]] + (on ? -1 : 1)); }); flash("Couldn’t update", error.message); }
    return;
  }
  if (k === "follow") {
    const on = y === "1", set = v => { feedAll().filter(p => p.pro_id === x).forEach(p => { p.following = v; }); if (feedS.profile && feedS.profile.data && feedS.profile.data.id === x) { feedS.profile.data.following = v; feedS.profile.data.followers = Math.max(0, feedS.profile.data.followers + (v ? 1 : -1)); } };
    set(on); render();
    const { error } = await c.rpc("feed_follow", { p_pro: x, p_on: on });
    if (error) { set(!on); render(); flash("Couldn’t follow", error.message); }
    return;
  }
  if (k === "share") {
    const url = location.origin + "/#fp-" + x, p = feedAll().find(q => q.id === x);
    try { if (navigator.share) await navigator.share({ title: p ? p.display_name + " on Shigo Connect" : "Shigo Connect", url }); else { await navigator.clipboard.writeText(url); flash("Link copied", "Share it anywhere."); } }
    catch (e) { if (e && e.name === "AbortError") return; }
    const r = await c.rpc("feed_share", { p_post: x }); if (!r.error) feedPatch(x, q => { if (!q._shared) { q._shared = true; q.share_count += 1; } });
    return;
  }
  if (k === "comments") return openSheet(x);
  if (k === "cclose") return closeSheet();
  if (k === "creply") { feedS.sheet.reply = x; feedS.sheet.editing = null; paintSheet(); return (document.getElementById("csin") || {}).focus?.(); }
  if (k === "ccancel") { feedS.sheet.reply = null; feedS.sheet.editing = null; const i = document.getElementById("csin"); if (i) i.value = ""; return paintSheet(); }
  if (k === "cedit") { const cm = feedS.sheet.list.find(q => q.id === x); if (!cm) return; feedS.sheet.editing = x; feedS.sheet.reply = null; const i = document.getElementById("csin"); if (i) { i.value = cm.body; i.focus(); } return paintSheet(); }
  if (k === "cdel") { if (!confirm("Delete this comment?")) return; const { error } = await c.rpc("feed_comment_delete", { p_id: x }); if (error) return flash("Couldn’t delete", error.message); await loadSheet(); const n = feedS.sheet.list.length; feedPatch(feedS.sheet.post, p => { p.comment_count = n; }); return; }
  if (k === "csend") {
    const S = feedS.sheet, i = document.getElementById("csin"), body = (i ? i.value : "").trim(); if (!S || !body) return;
    const res = S.editing ? await c.rpc("feed_comment_edit", { p_id: S.editing, p_body: body }) : await c.rpc("feed_comment", { p_post: S.post, p_parent: S.reply, p_body: body, p_as_pro: !!(document.getElementById("csas") || {}).checked });
    if (res.error) return flash("Couldn’t send", res.error.message);
    if (i) i.value = ""; S.reply = null; S.editing = null; await loadSheet(); const n = S.list.length; feedPatch(S.post, p => { p.comment_count = n; });
    const l = document.getElementById("cslist"); if (l) l.scrollTop = l.scrollHeight; return;
  }
  if (k === "prof") return feedOpenPro(x);
  if (k === "pback") { feedS.profile = null; return render(); }
  if (k === "del") { if (!confirm("Delete this post?")) return; const { error } = await c.rpc("feed_delete", { p_post: x }); if (error) return flash("Couldn’t delete", error.message); feedS.posts = feedS.posts.filter(p => p.id !== x); if (feedS.profile) feedS.profile.posts = feedS.profile.posts.filter(p => p.id !== x); flash("Post removed", ""); return render(); }
  if (k === "report") return modReportOpen("post", x);
  if (k === "crep") return modReportOpen("comment", x);
  if (k === "new") { feedS.compose = { kind: "text", body: "", link: "" }; return render(); }
  if (k === "cancel") { feedS.compose = null; return render(); }
  if (k === "publish") return feedPublish();
}
