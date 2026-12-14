/* Shigo Professional insights (Phase 9): a read-only analytics card on the Professional dashboard. Numbers come from the database (pro_analytics) and only cover your own posts, page and statuses. */
const inS = { days: 30, data: null, loading: false, err: "" };
(function () {
  const css = document.createElement("style");
  css.textContent = `.in-top{display:flex;gap:8px;margin:10px 0}.in-top button{flex:1}
.in-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0}
.in-t{padding:12px;border-radius:16px;background:var(--surface2)}.in-t small{display:block;color:var(--muted);font-weight:600;font-size:12px}.in-t b{display:block;font-size:22px;margin:2px 0}
.in-t .up{color:#0f9d58;font-weight:700;font-size:12px}.in-t .dn{color:#e5484d;font-weight:700;font-size:12px}
.in-chart{margin:12px 0 4px}.in-chart h4{font-size:13px;margin-bottom:4px}.in-chart svg{width:100%;height:76px;display:block}
.in-top5 .tg{align-items:flex-start;gap:10px;text-align:left}.in-top5 .tg>span:first-child{flex:1;min-width:0;word-break:break-word}.in-top5 .cnt{font-size:12px;color:var(--muted);white-space:nowrap}`;
  document.head.appendChild(css);
})();
const inN = n => (typeof fmtCount === "function" ? fmtCount(n) : String(Number(n) || 0));
function inDelta(c, p) {
  c = Number(c) || 0; p = Number(p) || 0;
  if (!p) return c ? '<span class="up">New</span>' : '<span class="muted">–</span>';
  const x = Math.round((c - p) / p * 100);
  return x === 0 ? '<span class="muted">0%</span>' : `<span class="${x > 0 ? "up" : "dn"}">${x > 0 ? "▲" : "▼"} ${Math.abs(x)}%</span>`;
}
function inBars(rows, key, color, label) {
  const n = rows.length, max = Math.max(1, ...rows.map(r => Number(r[key]) || 0)), W = 300, H = 64, bw = W / Math.max(1, n);
  const bars = rows.map((r, i) => { const v = Number(r[key]) || 0, h = v ? Math.max(3, v / max * H) : 1.5; return `<rect x="${(i * bw + bw * .12).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${(bw * .76).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${color}" opacity="${v ? 1 : .3}"><title>${esc(String(r.day || ""))}: ${v}</title></rect>`; }).join("");
  return `<div class="in-chart"><h4>${esc(label)}</h4><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(label)}, last ${n} days">${bars}</svg></div>`;
}
async function inLoad() {
  if (inS.loading) return; inS.loading = true; inS.err = "";
  const { data, error } = await client().rpc("pro_analytics", { p_days: inS.days });
  inS.loading = false; if (error) inS.err = error.message; else inS.data = data;
  render();
}
function proInsightsHtml() {
  if (!inS.data && !inS.loading && !inS.err) inLoad();
  const can = !!(proS.me && proS.me.can_publish), D = inS.data;
  const range = [7, 30, 90].map(d => `<button class="${inS.days === d ? "on" : ""}" data-ins="range|${d}" aria-pressed="${inS.days === d}">${d} days</button>`).join("");
  const quick = `<div class="in-top"><button class="pm-btn" data-ins="post">${typeof FI !== "undefined" ? FI.plus : ""}<span>New post</span></button><button class="pm-btn" data-ins="status"><span>New status</span></button><button class="pm-btn" data-ins="page"><span>My page</span></button></div>`;
  let body;
  if (inS.err) body = `<div class="banner" role="alert">Couldn’t load your insights: ${esc(inS.err)}</div><button class="btn s" data-ins="reload">Try again</button>`;
  else if (!D) body = `<p class="muted" style="padding:10px 0">Loading your insights…</p>`;
  else {
    const c = D.cur || {}, p = D.prev || {}, t = D.totals || {}, daily = D.daily || [];
    const eng = o => (Number(o.likes) || 0) + (Number(o.comments) || 0) + (Number(o.shares) || 0) + (Number(o.saves) || 0);
    const rate = c.post_views ? Math.round(eng(c) / c.post_views * 1000) / 10 : null;
    const tile = (l, v, d) => `<div class="in-t"><small>${l}</small><b>${inN(v)}</b>${d}</div>`;
    const top = (D.top || []).map(x => `<button class="tg" style="width:100%;text-align:left" data-ins="top|${esc(x.id)}"><span>${x.body ? esc(x.body) : "Photo post"}<br><small class="muted">${ago(x.created_at)}</small></span><span class="cnt">♥ ${inN(x.likes)} · 💬 ${inN(x.comments)} · ↗ ${inN(x.shares)} · 👁 ${inN(x.views)}</span></button>`).join("");
    body = `<div class="in-grid">${tile("New followers", c.followers, inDelta(c.followers, p.followers))}${tile("Posts", c.posts, inDelta(c.posts, p.posts))}${tile("Post views", c.post_views, inDelta(c.post_views, p.post_views))}${tile("Engagement", eng(c), inDelta(eng(c), eng(p)))}${tile("Page visits", c.profile_views, inDelta(c.profile_views, p.profile_views))}${tile("Status views", c.status_views, inDelta(c.status_views, p.status_views))}</div>
    <div class="tg"><span>Engagement rate</span><b>${rate === null ? "–" : rate + "%"}</b></div>
    ${inBars(daily.map(r => ({ day: r.day, v: r.engagement })), "v", "#e11d2e", "Engagement per day (likes, comments, shares, saves)")}${inBars(daily.map(r => ({ day: r.day, v: r.followers })), "v", "#2f5bff", "New followers per day")}
    <h4 style="margin:14px 0 6px">All time</h4><div class="tg"><span>Followers</span><b>${inN(t.followers)}</b></div><div class="tg"><span>Posts</span><b>${inN(t.posts)}</b></div><div class="tg"><span>Likes · comments · shares · saves</span><b>${inN(t.likes)} · ${inN(t.comments)} · ${inN(t.shares)} · ${inN(t.saves)}</b></div><div class="tg"><span>Post views</span><b>${inN(t.views)}</b></div>
    <h4 style="margin:14px 0 6px">Top posts</h4><div class="in-top5">${top || '<p class="muted">Your top posts will appear here once you publish.</p>'}</div>`;
  }
  return `<div class="card" id="insights"><h3>Insights</h3><p class="muted" style="font-size:13px;margin:4px 0 8px">Measured by Shigo for your own posts, page and statuses. Each person’s view counts once per day. Shigo does not promise any level of reach.</p>
  ${can ? "" : `<div class="banner" style="margin-bottom:8px">Your Professional plan isn’t active, so posting is paused. Your numbers stay available.</div>`}
  <div class="seg glassseg" role="group" aria-label="Period" style="margin-bottom:6px">${range}</div>${quick}${body}</div>`;
}
async function inAct(a) {
  const [k, x] = a.split("|");
  if (k === "range") { inS.days = Number(x) || 30; inS.data = null; inS.err = ""; render(); return inLoad(); }
  if (k === "reload") { inS.err = ""; inS.data = null; return inLoad(); }
  if (k === "post") { if (!(proS.me && proS.me.can_publish)) { proS.note = "Your Professional plan must be active to post."; return render(); } feedS.compose = { kind: "text", body: "", link: "" }; return go("feed"); }
  if (k === "status") return stCompOpen();
  if (k === "page") { const h = proS.me && proS.me.profile && proS.me.profile.handle; return h ? feedOpenPro(h) : undefined; }
  if (k === "top") { location.hash = "fp-" + x; return; }
}
