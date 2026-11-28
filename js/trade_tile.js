// "Live trade" tile for Home. Pure client-side: fed by every live frame the app already receives (Cloudflare relay / Supabase),
// keeps a ring buffer of ticks, draws entry/SL/TP lines. Plan details (TP1, R, open time, SL history) come from the existing
// /positions snapshot (Supabase REST, at most every 15 s while a trade is open). No extra Cloudflare requests, no tokens.
import {$, esc, ago, dur, num, money, cls, fmtT} from './ui.js';

const MAXPTS = 6000;
const B = {ticket: null, pts: [], marks: [], lastSl: null, lastVol: null, firstSeen: null};   // module-level: survives page changes
const EN = {info: null, at: 0, fetching: false, lastTrade: null, lastTradeAt: 0};

export function feed(lv) {                    // call for every live frame
  const d = lv?.data, p = d?.positions?.[0], tk = d?.tick;
  if (!p || !tk || tk.bid == null) {   // reset only after the position has been gone for 5 s (a single odd frame must not wipe the chart)
    if (!p && B.ticket != null) { B.flatSince = B.flatSince || Date.now(); if (Date.now() - B.flatSince > 5000) { B.ticket = null; B.pts = []; B.marks = []; EN.info = null; B.flatSince = null; } }
    return; }
  B.flatSince = null;
  const now = Date.now();
  if (p.ticket !== B.ticket) { Object.assign(B, {ticket: p.ticket, pts: [], marks: [], lastSl: p.sl, lastVol: p.volume, firstSeen: now}); EN.info = null; EN.at = 0; }
  const px = p.side === 'BUY' ? tk.bid : tk.ask;
  const last = B.pts[B.pts.length - 1];
  if (!last || now - last[0] >= 100) B.pts.push([now, px]);   // relay sends up to 8 frames/s (MT5 tick speed)
  if (B.pts.length > MAXPTS) B.pts.splice(0, B.pts.length - MAXPTS);
  if (B.lastSl != null && p.sl !== B.lastSl) B.marks.push({t: now, k: 'sl', v: p.sl});
  if (B.lastVol != null && p.volume < B.lastVol - 1e-9) B.marks.push({t: now, k: 'partial', v: px});
  B.lastSl = p.sl; B.lastVol = p.volume;
}


// Engine panel (same tile): live order-flow readings, Observer last signal, latest HM/engine decisions. Fed by every relay frame.
const Z = v => v == null ? '—' : (v >= 0 ? '+' : '') + Number(v).toFixed(2);
function wallTxt(ws, side) {
  const w = (ws || [])[0];
  return w ? `<b class="num">${num(w.px, 0)}</b> ${num(w.btc, 0)} BTC <span class="muted">(${esc(w.state || '')}, ${num(w.dist, 0)}$)</span>` : '<span class="muted">none</span>';
}
function edgeHtml(e) {
  if (!e || !e.ok) return '<div class="muted tt-es">Edge model unavailable</div>';
  const v = Number(e.edge || 0), w = Math.min(50, Math.abs(v) / 2), age = e.t ? Math.max(0, Math.round(Date.now() / 1000 - e.t)) : null;
  const bar = `<div class="tt-eb"><div class="tt-ebm"></div><div class="tt-ebf ${v >= 0 ? 'pos' : 'neg'}" style="${v >= 0 ? 'left:50%' : 'right:50%'};width:${w}%"></div></div>`;
  const top = (e.top || []).slice(0, 3).map(t => `<li><b>${esc(t[0])}</b> <span class="num ${t[1] >= 0 ? 'pos' : 'neg'}">${t[1] >= 0 ? '+' : ''}${Number(t[1]).toFixed(0)}</span> <span class="muted">${esc(String(t[2] || '').slice(0, 90))}</span></li>`).join('');
  return `<div class="tt-eg"><span>Edge <b class="num ${v >= 12 ? 'pos' : v <= -12 ? 'neg' : ''}">${v >= 0 ? '+' : ''}${v.toFixed(0)}</b></span>
    <span>Conf <b class="num">${e.conf ?? '—'}</b></span><span>Regime <b>${esc(e.regime || '—')}</b></span>
    <span class="muted">${age != null ? age + ' s' : ''}</span></div>${bar}<ul class="tt-dec tt-ef">${top}</ul>`;
}
function cluTxt(f, side) {
  const cs = ((f.clusters || {})[side]) || [];
  if (!cs.length) return `<div class="tt-cl"><span class="muted">${side === 'bid' ? 'Bid' : 'Ask'} book not synced</span></div>`;
  return cs.map(c => `<div class="tt-cl">${side === 'bid' ? 'Bid' : 'Ask'} <b class="num">${num(c.px, 0)}</b> · ${Number(c.btc).toFixed(1)} BTC · $${num(c.dist, 0)} ${side === 'bid' ? 'below' : 'above'}
    ${c.wall ? '<span class="tt-tag w">WALL</span>' : ''}${c.pulled ? '<span class="tt-tag p">pulled</span>' : ''}<span class="muted"> ${c.held ? 'held ' : ''}${Math.round(c.age_s || 0)}s</span></div>`).join('');
}
function engHtml(d) {
  const f = d.flow || {}, o = d.observer_last, m = d.mgmt || [];
  const zc = v => v == null ? '' : v >= 1 ? 'pos' : v <= -1 ? 'neg' : '';
  const flow = f.ok ? `<div class="tt-eg"><span>Δz60 <b class="num ${zc(f.delta_z60)}">${Z(f.delta_z60)}</b></span>
      <span>Imb ±25 <b class="num ${zc((f.imb || {})['25'] * 4)}">${Z((f.imb || {})['25'])}</b></span>
      <span>Δ60s <b class="num">${Z((f.delta_btc || {})['60'])}</b> BTC</span>
      <span>Bias <b>${esc(f.bias || '—')}</b> ${f.score != null ? '(' + Z(f.score) + ')' : ''}</span>
      ${f.absorption ? `<span>Absorb <b>${esc(f.absorption)}</b></span>` : ''}</div>
    ${f.clusters ? cluTxt(f, 'ask') + cluTxt(f, 'bid') : `<div class="tt-eg"><span>Bid wall ${wallTxt(f.bid_walls)}</span><span>Ask wall ${wallTxt(f.ask_walls)}</span></div>`}
    ${(f.pulled || []).length ? `<div class="tt-eg"><span>Pulled ${f.pulled.map(p => `${esc(p.side)} ${num(p.px, 0)} (${p.ago_s}s)`).join(', ')}</span></div>` : ''}
    <div class="muted tt-es">flow ${esc(f.venue || '')} · ${f.age_s ?? '—'} s old</div>`
    : `<div class="muted tt-es">Order flow unavailable${f.age_s != null ? ' (' + f.age_s + ' s old)' : ''}</div>`;
  const obs = o ? `<div class="tt-eg"><span>Observer <span class="side-b ${esc(o.side)}">${esc(o.side)}</span> conf <b>${o.conf ?? '—'}</b> @ ${num(o.price, 0)} · ${esc(o.time_utc ? ago(o.time_utc) : '')}</span></div>` : '<div class="muted tt-es">No Observer signal since monitor start</div>';
  const dec = m.length ? m.slice(0, 4).map(x => `<li><span class="muted num">${esc(x.ts_utc ? fmtT(x.ts_utc) : '')}</span> <b>${esc(String(x.setup || x.dir || '').replace(/^trade_mgmt_/, ''))}</b> · ${esc(x.action || '')}<div class="muted tt-es">${esc(x.why || '')}</div></li>`).join('') : '<li class="muted">No decisions yet</li>';
  return `<div class="tt-eh">Edge model (multi-factor, 1 s)</div>${edgeHtml(d.edge)}<div class="tt-eh">Order flow (live)</div>${flow}${obs}<div class="tt-eh">Latest HM / engine decisions</div><ul class="tt-dec">${dec}</ul>`;
}
function renderEng(root, d) {
  let el = root.querySelector('#tt-eng');
  if (!el) { const b = root.querySelector('#tt-body'); if (!b) return; el = document.createElement('div'); el.id = 'tt-eng'; el.className = 'tt-eng'; b.after(el); }
  if (!d) { el.innerHTML = ''; return; }
  const h = engHtml(d); if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; }
}
if (typeof document !== 'undefined' && !document.getElementById('tt-eng-css')) {
  const st = document.createElement('style'); st.id = 'tt-eng-css';
  st.textContent = `.tt-eb{position:relative;height:6px;border-radius:3px;background:rgba(255,255,255,.08);margin:4px 0 2px}
.tt-ebm{position:absolute;left:50%;top:-2px;width:1px;height:10px;background:rgba(255,255,255,.35)}
.tt-ebf{position:absolute;top:0;height:6px;border-radius:3px}.tt-ebf.pos{background:#22c55e}.tt-ebf.neg{background:#ef4444}
.tt-ef li{font-size:11.5px}
.tt-cl{font-size:12px;margin:1px 0}.tt-tag{font-size:10px;font-weight:700;border-radius:4px;padding:0 4px;margin-left:4px}
.tt-tag.w{background:rgba(234,179,8,.25);color:#facc15}.tt-tag.p{background:rgba(239,68,68,.22);color:#f87171}
.tt-eng{margin-top:10px;border-top:1px solid rgba(255,255,255,.08);padding-top:8px;font-size:12.5px}
.tt-eh{font-size:11px;letter-spacing:.06em;text-transform:uppercase;opacity:.7;margin:6px 0 4px}
.tt-eg{display:flex;flex-wrap:wrap;gap:4px 12px;margin:2px 0}.tt-es{font-size:11.5px}
.tt-dec{list-style:none;margin:0;padding:0}.tt-dec li{margin:3px 0;line-height:1.3}
.tt-eng .pos{color:#2ee6a6}.tt-eng .neg{color:#ff5f7e}`;
  document.head.appendChild(st);
}

export function makeTile(root, api, cur) {
  let mode = null, cv = null, destroyed = false;
  const body = () => $('#tt-body', root);
  const enrich = async p => {
    if (EN.fetching || Date.now() - EN.at < 15000) return;
    EN.fetching = true; EN.at = Date.now();
    try { const r = await api('/api/positions'); EN.info = (r.items || []).find(x => x.ticket === p.ticket) || null; } catch (e) {}
    EN.fetching = false;
  };
  const lastTrade = async () => {
    if (EN.fetching || Date.now() - EN.lastTradeAt < 30000) return;
    EN.fetching = true; EN.lastTradeAt = Date.now();
    try {
      const r = await api('/api/trades');
      const c = (r.items || []).filter(t => t.state === 'closed').sort((a, b) => String(b.closed_utc || '').localeCompare(String(a.closed_utc || '')));
      EN.lastTrade = c[0] || null;
    } catch (e) {}
    EN.fetching = false;
  };
  const setMode = m => {
    if (mode === m) return; mode = m;
    if (m === 'open') {
      body().innerHTML = `<div class="tt-grid">
        <div class="tt-l"><div class="tt-head" id="tt-h"></div>
          <div class="tt-pnl num" id="tt-pnl">—</div><div class="tt-r muted" id="tt-r"></div>
          <dl class="kv tt-kv"><dt>Entry</dt><dd id="tt-en">—</dd><dt>Price</dt><dd id="tt-px">—</dd><dt>SL</dt><dd id="tt-sl">—</dd><dt>TP1</dt><dd id="tt-tp1">—</dd><dt>TP</dt><dd id="tt-tp">—</dd><dt>In trade</dt><dd id="tt-t">—</dd></dl></div>
        <div class="tt-c"><canvas id="tt-cv"></canvas><div class="why" id="tt-note"></div></div></div>`;
      cv = $('#tt-cv', root);
    } else cv = null;
  };
  const draw = (p, plan, R) => {
    if (!cv || !cv.parentElement) return;
    const w = cv.parentElement.clientWidth, h = 150, dpr = devicePixelRatio || 1;
    if (!w) return;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const pts = B.pts; if (pts.length < 2) { g.fillStyle = '#9aa6c0'; g.font = '12px sans-serif'; g.fillText('collecting ticks…', 8, 20); return; }
    const lv = [['Entry', p.open, 'rgba(255,255,255,.55)'], ['SL', p.sl, '#ff5f7e'], ['TP', p.tp, '#2ee6a6']];
    if (plan.tp1) lv.splice(2, 0, ['TP1', plan.tp1, '#45d4ff']);
    const prices = pts.map(q => q[1]); let lo = Math.min(...prices, p.open, p.sl || p.open), hi = Math.max(...prices, p.open, p.sl || p.open);
    const span = Math.max(hi - lo, R || 0, 5) * 1.15, mid = (hi + lo) / 2; lo = mid - span / 2 * 1.1; hi = mid + span / 2 * 1.1;   // lines far away are pinned to the edge
    const L = 6, Rr = 74, t0 = pts[0][0], t1 = pts[pts.length - 1][0], X = t => L + (t - t0) / Math.max(1, t1 - t0) * (w - L - Rr), Y = v => h - 6 - (v - lo) / (hi - lo) * (h - 12);
    g.font = '600 10px sans-serif'; g.lineWidth = 1;
    let pinned = 0;
    for (const [n, v, c] of lv) { if (!v) continue; const raw = Y(v); let y = Math.min(h - 7, Math.max(8, raw)); const pin = raw !== y; if (pin && raw < y) y += 11 * pinned++; g.strokeStyle = c; g.fillStyle = c; g.setLineDash(pin ? [1, 5] : [4, 4]); g.beginPath(); g.moveTo(L, y); g.lineTo(w - Rr, y); g.stroke(); g.setLineDash([]); g.fillText((pin ? (raw < y ? '↑ ' : '↓ ') : '') + n + ' ' + num(v, 0), w - Rr + 3, y + 3); }
    const up = (p.pnl ?? 0) >= 0; g.strokeStyle = up ? '#2ee6a6' : '#ff5f7e'; g.lineWidth = 1.8; g.beginPath();
    pts.forEach((q, i) => i ? g.lineTo(X(q[0]), Y(q[1])) : g.moveTo(X(q[0]), Y(q[1]))); g.stroke();
    const e = pts[pts.length - 1]; g.fillStyle = '#fff'; g.beginPath(); g.arc(X(e[0]), Y(e[1]), 3, 0, 7); g.fill();
    for (const m of B.marks) { if (m.t < t0) continue; const x = X(m.t); g.fillStyle = m.k === 'partial' ? '#ffc145' : '#a99bff'; g.beginPath(); g.moveTo(x, h - 14); g.lineTo(x - 4, h - 6); g.lineTo(x + 4, h - 6); g.fill(); g.fillText(m.k === 'partial' ? 'P' : 'SL', x - 5, h - 16); }
  };
  return {
    update(lv) {
      if (destroyed || !body()) return;
      const d = lv?.data, p = d?.positions?.[0], tk = d?.tick;
      $('#tt-chip', root).innerHTML = '';
      renderEng(root, d);
      if (!d) { setMode('none'); body().innerHTML = '<div class="muted" style="font-size:13px">No live data yet.</div>'; mode = 'none'; return; }
      if (!p) {
        lastTrade();
        const t = EN.lastTrade; mode = null;
        const lt = t ? `Last closed: <b>${esc(t.side || '')}</b> ${num(t.volume, 2)} · ${num(t.entry, 1)} → ${num(t.close_price, 1)}${t.close_reason ? ' (' + esc(t.close_reason) + ')' : ''} · <b class="${cls(t.net_profit_acc)}">${t.net_profit_acc != null ? money(t.net_profit_acc, cur(), true) : '—'}</b>${t.closed_utc ? ` · ${fmtT(t.closed_utc)} Rome, ${esc(ago(t.closed_utc))}` : ''}` : 'No closed trade recorded yet.';
        const html = `<div class="tt-flat"><span class="tag">No open trade</span><div style="margin-top:8px;font-size:13px">${lt}</div></div>`;
        if (body().dataset.h !== html) { body().innerHTML = html; body().dataset.h = html; }
        return;
      }
      body().dataset.h = ''; setMode('open'); enrich(p);
      const info = EN.info || {}, plan = info.plan?.plan || {}, st = info.plan?.state || {};
      const px = tk ? (p.side === 'BUY' ? tk.bid : tk.ask) : null, entry = p.open;
      const R = st.R || (st.initial_sl ? Math.abs(entry - st.initial_sl) : null) || (plan.sl ? Math.abs(entry - plan.sl) : null);
      const dir = p.side === 'BUY' ? 1 : -1, rr = R && px != null ? dir * (px - entry) / R : null;
      const opened = st.opened_utc || null;
      const tOpen = opened ? new Date(String(opened).replace(' ', 'T')).getTime() : B.firstSeen;
      $('#tt-h').innerHTML = `<span class="side-b ${esc(p.side)}">${esc(p.side)}</span> <b class="num">${num(p.volume, 2)}</b> BTCUSD${st.tp1_done ? ' <span class="tag">TP1 done</span>' : ''}`;
      const pe = $('#tt-pnl'); pe.textContent = money(p.pnl, cur(), true); pe.className = 'tt-pnl num ' + cls(p.pnl);
      $('#tt-r').textContent = (rr != null ? `${rr >= 0 ? '+' : ''}${rr.toFixed(2)} R` : 'R n/a') + (px != null ? ` · ${(dir * (px - entry) >= 0 ? '+' : '')}${num(dir * (px - entry), 1)} $/BTC` : '');
      $('#tt-en').textContent = num(entry, 2); $('#tt-px').textContent = px != null ? num(px, 2) : '—';
      $('#tt-sl').textContent = num(p.sl, 2); $('#tt-tp1').textContent = plan.tp1 ? num(plan.tp1, 0) + (st.tp1_done ? ' ✓' : '') : '—'; $('#tt-tp').textContent = num(p.tp, 2);
      $('#tt-t').textContent = tOpen ? dur(Math.max(0, (Date.now() - tOpen) / 1000)) : '—';
      $('#tt-note').textContent = `${B.pts.length} live ticks since the app saw this trade · ▲ SL moved · P partial`;
      draw(p, plan, R);
    },
    destroy() { destroyed = true; },
  };
}
