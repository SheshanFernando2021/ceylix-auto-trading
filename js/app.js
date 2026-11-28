// Ceylix Auto Trading PWA. Read-only views over the CEYLIX HM service. Live data via SSE (zero AI tokens).
import {$, $$, esc, fmtDT, fmtT, fmtD, ago, dur, num, money, pct, cls, chip, empty, tween, tilt, parallax, avatar, md, BOT_COLORS} from './ui.js';
import {makeChart, stepPoints} from './chart.js';
import {makeNetwork, BOT_ORDER} from './network.js';
import * as D from './data.js';
import * as TT from './trade_tile.js';
import * as PUSH from './push.js';

const S = {live: null, lastMsg: 0, session: null, es: null, page: null, net: null, cur: 'EUR', activity: []};
const main = () => $('#main');

// ------------------------------------------------------------------ API
async function api(path) {
  try { return await D.api(path); }
  catch (e) {
    if (e instanceof D.AuthError) { showLogin(e.message === 'auth_not_configured' ? 'Server passphrase not set yet. Run scripts/set_passphrase.py on the server.' : ''); throw new Error('unauthorized'); }
    throw e;
  }
}

// ------------------------------------------------------------------ live stream
function startStream() {
  if (S.es) S.es.close();
  S.es = D.stream({
    alive: () => { S.lastMsg = Date.now(); },
    live: (l, changed) => { S.live = l; D.setLive(l); TT.feed(l); onLive(changed); },
    heartbeat: h => { if (S.live && h.data === undefined) Object.assign(S.live, h); else S.live = h; D.setLive(S.live); onLive(false); },
    activity: items => onActivity(items),
    error: () => renderBanner(),
    unauth: () => showLogin(),
  });
}
setInterval(() => renderBanner(), 3000);

function connState() {
  if (!navigator.onLine) return {ok: false, kind: 'offline'};
  if (!S.lastMsg || Date.now() - S.lastMsg > (S.es?.staleAfterMs || 12000)) return {ok: false, kind: 'server'};
  if (S.live && !S.live.service?.connected) return {ok: false, kind: 'service'};
  return {ok: true};
}
function renderBanner() {
  const el = $('#banner'); if (!el) return;
  const c = connState(); let h = '';
  if (S.session?.banner) h += `<div class="banner info"><div><b>${esc(S.session.banner)}</b></div></div>`;
  if (!c.ok) {
    const last = S.live?.as_of;
    const msg = {offline: ['You are offline', 'No live data is shown while offline. Nothing on screen is current.'],
      server: [D.MODE === 'supabase' ? 'Connection to Supabase lost' : 'Connection to the PWA server lost', 'Reconnecting… values on screen are frozen at the last update' + (last ? ` (${fmtDT(last)})` : '') + '.'],
      service: ['CEYLIX service disconnected', (S.live?.service?.reason || 'live.json not updating') + (last ? ` · last update ${fmtDT(last)} (${ago(last)}). Values shown are last known, not live.` : '. No live data is available.')]}[c.kind];
    h += `<div class="banner"><div><b>${esc(msg[0])}</b>${esc(msg[1])}</div></div>`;
  } else if (S.live?.status === 'delayed') {
    h += `<div class="banner warn"><div><b>Live data delayed</b>Last service update ${esc(ago(S.live.as_of))}.</div></div>`;
  }
  if (el.innerHTML !== h) el.innerHTML = h;
  const st = c.ok ? (S.live?.status || 'unavailable') : (c.kind === 'service' && S.live?.as_of ? 'historical' : 'unavailable');
  const p = $('#conn'); if (p) p.innerHTML = chip(st);
}
function onLive(changed) { renderBanner(); try { if (S.page?.onLive) S.page.onLive(S.live, changed); } catch (e) { console.warn('onLive', e); } }
function onActivity(items) {
  S.activity = [...items, ...S.activity].slice(0, 50);
  try { if (S.page?.onActivity) S.page.onActivity(items); } catch (e) { console.warn('onActivity', e); }
}

// ------------------------------------------------------------------ login
function showLogin(note) {
  if (S.es) { S.es.close(); S.es = null; }
  document.body.innerHTML = `<div class="aurora"><i></i><i></i><i></i><i></i></div><div class="grain"></div>
  <div class="login"><form class="card tilt enter" id="lf" autocomplete="on">
    <img src="icons/icon-192.png" alt=""><h1>Ceylix Auto Trading</h1>
    <div class="muted" style="font-size:13px;margin-bottom:18px">Read-only dashboard · enter your access passphrase</div>
    <input type="text" name="username" autocomplete="username" value="${esc(S.session?.email || 'ceylix')}" hidden>
    <input class="inp" type="password" name="passphrase" id="pp" placeholder="Passphrase" autocomplete="current-password" required>
    <button class="btn pri" style="width:100%;margin-top:12px;padding:12px">Unlock</button>
    <div id="lerr" class="why" style="min-height:18px;color:#ffb3bf">${esc(note || '')}</div></form></div>`;
  tilt(); parallax();
  $('#lf').onsubmit = async e => {
    e.preventDefault(); $('#lerr').textContent = '';
    const btn = $('#lf button'); btn.disabled = true; btn.textContent = 'Unlocking…';
    const r = await D.login($('#pp').value).catch(() => ({ok: false, error: 'network'}));
    btn.disabled = false; btn.textContent = 'Unlock';
    if (r.ok) { location.hash = location.hash || '#/home'; boot(); }
    else $('#lerr').textContent = r.error === 'too_many_attempts' ? 'Too many attempts. Try again later.' : r.error === 'auth_not_configured' ? 'Passphrase not set on the server yet.' : r.error === 'network' ? 'Cannot reach the server.' : 'Wrong passphrase.';
  };
}

// ------------------------------------------------------------------ shell
const ICONS = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/>',
  live: '<path d="M3 17l5-6 4 3 6-8 3 3"/><circle cx="18" cy="6" r="1.2"/>',
  trades: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h8M8 17h5"/>',
  bots: '<circle cx="12" cy="6" r="2.5"/><circle cx="5" cy="17" r="2.5"/><circle cx="19" cy="17" r="2.5"/><path d="M10.5 8 6.5 15M13.5 8l4 7M7.5 17h9"/>',
  audit: '<path d="M9 4h6l1 2h3v14H5V6h3z"/><path d="m9 13 2 2 4-4"/>',
  health: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
  growth: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'
};
const NAV = [['home', 'Home'], ['live', 'Live'], ['growth', 'Growth'], ['trades', 'Trades'], ['bots', 'Bots'], ['audit', 'Audit'], ['health', 'Health']];
function shell() {
  const tabs = (cls_) => NAV.map(([k, l]) => `<a class="tab" data-k="${k}" href="#/${k}"><svg viewBox="0 0 24 24">${ICONS[k]}</svg><span>${l}</span></a>`).join('');
  document.body.innerHTML = `<div class="aurora"><i></i><i></i><i></i><i></i></div><div class="grain"></div>
  <header class="topbar"><div class="brand"><img src="icons/icon-192.png" alt=""><div>Ceylix Auto Trading<small>BTCUSD · HM execution</small></div></div>
    <div class="sp"></div><button class="btn" id="bell" hidden></button><a id="conn" href="#/health"></a></header>
  <div class="app"><nav class="side">${tabs()}</nav><main id="main"><div id="banner"></div><div id="page"></div></main></div>
  <nav class="tabbar">${tabs()}</nav>`;
  // phone tab bar: 5 tabs (health via status pill)
  $$('.tabbar .tab[data-k="health"]').forEach(x => x.remove());
  parallax();
  bellInit();
}
async function bellInit() {
  const b = $('#bell'); if (!b || !PUSH.supported()) return;
  const paint = async () => { const st = await PUSH.state().catch(() => ({s: 'off'})); b.hidden = false; b.dataset.s = st.s;
    b.textContent = st.s === 'on' ? '🔔 Alerts on' : st.s === 'denied' ? '🔕 Alerts blocked' : '🔔 Enable trade notifications'; b.classList.toggle('pri', st.s === 'off'); b.title = st.s === 'denied' ? 'Allow notifications for this app in Chrome site settings' : ''; };
  b.onclick = async () => { if (b.dataset.s === 'denied') { alert('Notifications are blocked. In Chrome: Site settings > Notifications > allow, then reopen the app.'); return; }
    b.disabled = true; try { if (b.dataset.s === 'on') await PUSH.disable(); else await PUSH.enable(); } catch (e) { alert('Could not enable notifications: ' + e.message); } b.disabled = false; paint(); };
  await paint(); PUSH.refresh();
}
function setNav(k) { $$('.tab').forEach(t => t.classList.toggle('on', t.dataset.k === k)); }

// ------------------------------------------------------------------ router
const ROUTES = {home: Home, live: Live, growth: Growth, trades: Trades, trade: Trade, bots: Bots, audit: Audit, health: Health};
async function route() {
  const [, k = 'home', arg] = (location.hash || '#/home').split('/');
  const R = ROUTES[k] || Home;
  if (!$('#page')) return;  // not logged in / shell not built yet
  if (S.page?.destroy) try { S.page.destroy(); } catch {}
  setNav(k === 'trade' ? 'trades' : k);
  const pg = $('#page'); pg.innerHTML = '<div class="card"><div class="skeleton" style="width:40%"></div><div class="skeleton" style="margin-top:10px"></div></div>';
  window.scrollTo({top: 0});
  S.page = {};
  try { S.page = (await R(pg, decodeURIComponent(arg || ''))) || {}; }
  catch (e) { if (e.message !== 'unauthorized' && e.message !== 'auth') pg.innerHTML = `<div class="card">${empty('Could not load this page', e.message)}</div>`; }
  tilt(pg);
  if (S.live && S.page.onLive) S.page.onLive(S.live, true);
}
addEventListener('hashchange', route);

// ------------------------------------------------------------------ helpers
const statusOf = () => connState().ok ? (S.live?.status || 'unavailable') : (S.live?.as_of ? 'historical' : 'unavailable');
const sideB = s => s ? `<span class="side-b ${esc(s)}">${esc(s)}</span>` : '';
const STATE_TXT = {disconnected: ['Service disconnected', 'bad'], daily_limit_hit: ['Daily loss limit hit — no new entries', 'bad'],
  in_trade: ['In a trade — HM managing', 'good'], order_pending: ['Limit order working', ''], watching_ready: ['Watching — entries allowed', 'good'],
  watching_blocked: ['Watching — entries blocked', '']};
function liveState(d, connected) {
  if (!connected || !d) return 'disconnected';
  if (d.risk?.limit_hit) return 'daily_limit_hit';
  if ((d.positions || []).length) return 'in_trade';
  if ((d.orders || []).length) return 'order_pending';
  return d.entries_allowed ? 'watching_ready' : 'watching_blocked';
}
const BLOCK_TXT = b => ({m1_candles_stale: 'M1 candles stale', restricted_window: 'Restricted window'}[b] || String(b).replace(/_/g, ' '));
const actRow = a => `<div class="row">${avatar(a.bot)}<div class="grow"><div class="t1">${esc(a.bot)}${a.counterpart ? ` <span class="muted">→ ${esc(a.counterpart)}</span>` : ''} <span class="tag">${esc(a.kind || 'event')}</span></div>
  <div class="t2">${esc(a.summary || a.body || '')}</div></div><div class="muted num" style="font-size:11px;text-align:right">${esc(fmtT(a.ts_utc))}<br>${esc(ago(a.ts_utc))}</div></div>`;

// ================================================================== HOME
async function Home(pg) {
  const [sum, bots, act] = await Promise.all([api('/api/summary'), api('/api/bots'), api('/api/activity?since=' + new Date(Date.now() - 864e5).toISOString().slice(0, 19) + 'Z')]);
  S.cur = sum.currency || S.cur;
  pg.innerHTML = `
  <div class="page-title enter"><h1>Home</h1><span class="sub">Capital Point demo · BTCUSD</span></div>
  <div class="grid c4">
    <div class="card tilt enter span2" id="hero">
      <h3>Current state <span id="h-chip"></span></h3>
      <div id="h-state"></div>
      <div style="display:flex;align-items:flex-end;gap:16px;margin-top:14px;flex-wrap:wrap">
        <div><div class="muted" style="font-size:11.5px">BTCUSD bid</div><div class="big-price num" id="h-bid">—</div></div>
        <div class="kv" style="flex:1;min-width:150px"><dt>Ask</dt><dd id="h-ask">—</dd><dt>Spread</dt><dd id="h-spr">—</dd><dt>Tick</dt><dd id="h-tick">—</dd></div>
      </div>
      <div id="h-blocks" style="margin-top:10px"></div>
    </div>
    <div class="card enter span4" id="tt"><h3>Live trade <span id="tt-chip"></span></h3><div id="tt-body"></div></div>
    <div class="card tilt enter kpi"><div class="lab">Today P&amp;L</div><div class="val num" id="k-day">—</div><div class="foot" id="k-day-f"></div></div>
    <div class="card tilt enter kpi ringcard" style="display:flex;gap:14px;align-items:center"><div class="ring" id="k-ring"><span id="k-ring-t">—</span></div>
      <div><div class="lab">Daily loss allowance used</div><div class="foot" id="k-ring-f" style="margin-top:6px"></div></div></div>
    <div class="card tilt enter kpi"><div class="lab">This week P&amp;L</div><div class="val num" id="k-week">—</div><div class="foot" id="k-week-f"></div></div>
    <div class="card tilt enter kpi"><div class="lab">Win rate</div><div class="val num" id="k-wr">—</div><div class="foot" id="k-wr-f"></div></div>
    <div class="card tilt enter kpi"><div class="lab">Trades</div><div class="val num" id="k-n">—</div><div class="foot" id="k-n-f"></div></div>
    <div class="card tilt enter kpi m2"><div class="lab">Position</div><div id="k-pos" class="val sm">—</div><div class="foot" id="k-pos-f"></div></div>
    <div class="card enter span2" style="padding-bottom:10px"><h3>Bots network <span id="net-chip"></span></h3>
      <div class="net"><canvas id="netc"></canvas></div><div id="net-note" class="why" style="text-align:center;margin-top:-4px"></div></div>
    <div class="card tilt enter span2"><h3>Latest bot messages</h3><div class="list feed" id="feed"></div></div>
  </div>`;
  const tile = TT.makeTile($('#tt'), api, () => S.cur);
  tile.update(S.live);
  const net = makeNetwork($('#netc'));
  net.setLinkCounts(bots.links);
  let acts = (act.items || []).slice();
  const renderFeed = () => {
    const st = act.status === 'unavailable' && !acts.length ? 'unavailable' : 'historical';
    $('#net-chip').innerHTML = act.status === 'unavailable' && !acts.length ? chip('unavailable') : acts.length && (Date.now() - new Date(acts[0].ts_utc)) < 6e5 ? chip('live', 'active') : chip(st, 'idle');
    $('#feed').innerHTML = acts.length ? acts.slice(0, 7).map(actRow).join('') :
      empty(act.status === 'unavailable' ? 'Bot activity is not being logged yet' : 'No bot messages in the last 24 h',
        act.status === 'unavailable' ? (act.reason || '') + ' — the network animates only on real logged messages.' : 'The network animates only when a real message is logged.');
    $('#net-note').textContent = acts.length ? `Last message ${ago(acts[0].ts_utc)} · pulses = real logged messages only` : 'Idle — no logged bot messages. No simulated traffic.';
  };
  renderFeed();
  const applySum = s => {
    const c = s.currency || S.cur, d = s.daily, db = s.db || {}, wk = db.week || {}, at = db.all_time || {}, td = db.today_trades || {};
    if (d) {
      tween($('#k-day'), d.net_acc, v => money(v, c, true)); $('#k-day').className = 'val num ' + cls(d.net_acc);
      $('#k-day-f').innerHTML = `${chip(s.daily_status)} realised ${money(d.realised_acc, c, true)} · floating ${money(d.floating_acc, c, true)}`;
      const p = Math.min(100, (d.used_pct || 0) * 100); const ring = $('#k-ring');
      ring.style.setProperty('--p', p.toFixed(1)); ring.style.setProperty('--rc', p > 75 ? 'var(--sell)' : p > 40 ? 'var(--delayed)' : 'var(--live)');
      $('#k-ring-t').textContent = p.toFixed(0) + '%';
      $('#k-ring-f').innerHTML = `${money(d.used_acc, c)} of ${money(d.limit_acc, c)} ($${num(d.limit_usd, 0)})<br>${money(d.remaining_acc, c)} left · resets ${fmtT(d.reset_utc)} Rome`;
    } else {
      $('#k-day').textContent = '—'; $('#k-day-f').innerHTML = `${chip('unavailable')} ${esc(s.daily_reason || '')}`;
      $('#k-ring-t').textContent = '—'; $('#k-ring-f').innerHTML = chip('unavailable');
    }
    if (s.db_status === 'historical') {
      $('#k-week').textContent = wk.trades ? money(wk.net_acc, c, true) : money(0, c); $('#k-week').className = 'val num ' + cls(wk.net_acc);
      $('#k-week-f').innerHTML = `${chip('historical')} closed trades, Mon–Sun Rome${wk.trades && wk.net_known_for < wk.trades ? ` · ${wk.trades - wk.net_known_for} without P&L` : ''}`;
      $('#k-wr').textContent = at.win_rate == null ? '—' : pct(at.win_rate);
      $('#k-wr-f').innerHTML = at.trades ? `${at.wins}W / ${at.losses}L all-time · week ${wk.win_rate == null ? '—' : pct(wk.win_rate)}` : 'No closed trades yet';
      $('#k-n').textContent = `${td.trades || 0} / ${wk.trades || 0}`;
      $('#k-n-f').innerHTML = `today / this week · ${at.trades || 0} all-time${db.open_trades ? ` · ${db.open_trades} open` : ''}`;
    } else {
      for (const k of ['#k-week', '#k-wr', '#k-n']) $(k).textContent = '—';
      for (const k of ['#k-week-f', '#k-wr-f', '#k-n-f']) $(k).innerHTML = `${chip('unavailable')} ${esc(db.reason || '')}`;
    }
  };
  applySum(sum);
  let lastBid = null;
  const onLive = (lv) => {
    tile.update(lv);
    const d = lv.data, ok = connState().ok && lv.service?.connected, st = statusOf();
    const stt = liveState(d, ok), [txt, k] = STATE_TXT[stt];
    $('#h-state').innerHTML = `<span class="state-pill ${k}">${esc(txt)}</span>${d && d.trading_enabled === false ? ' <span class="tag">trading disabled in config</span>' : ''}`;
    $('#h-chip').innerHTML = chip(st, lv.as_of ? fmtT(lv.as_of) : '');
    const tk = d?.tick; const tst = lv.fields?.tick?.status || 'unavailable';
    if (tk) {
      const el = $('#h-bid'); el.textContent = num(tk.bid, 2); el.classList.toggle('dim', tst !== 'live' || !ok);
      if (lastBid != null && tk.bid !== lastBid && ok) { el.classList.remove('flash-up', 'flash-dn'); void el.offsetWidth; el.classList.add(tk.bid > lastBid ? 'flash-up' : 'flash-dn'); }
      lastBid = tk.bid;
      $('#h-ask').textContent = num(tk.ask, 2); $('#h-spr').textContent = '$' + num(tk.spread, 2);
      $('#h-tick').innerHTML = ok ? chip(tst, tk.age_s != null ? `${tk.age_s}s` : '') : chip(lv.as_of ? 'historical' : 'unavailable');
    }
    const bl = d?.entry_blocks || [];
    $('#h-blocks').innerHTML = bl.length ? bl.map(b => `<span class="tag">⛔ ${esc(BLOCK_TXT(b))}</span>`).join('') : (d ? '<span class="tag">✓ all entry gates open</span>' : '');
    const p = (d?.positions || [])[0];
    $('#k-pos').innerHTML = p ? `${sideB(p.side)} <span class="num">${num(p.volume, 2)} @ ${num(p.open, 1)}</span>` : (d ? 'Flat' : '—');
    $('#k-pos-f').innerHTML = p ? `<span class="${cls(p.pnl)}">${money(p.pnl, S.cur, true)}</span> · SL ${num(p.sl, 1)} · TP ${num(p.tp, 1)}` : ((d?.orders || []).length ? `${d.orders.length} working order(s)` : 'No open position');
    if (d?.risk?.verified) { const r = d.risk; applySum({...sumCache, currency: d.account?.currency, daily_status: st,
      daily: {...sumCache.daily, net_acc: r.net_acc, realised_acc: r.realised_acc, floating_acc: r.floating_acc, limit_acc: r.limit_acc, limit_usd: r.limit_usd,
        remaining_acc: r.remaining_acc, used_acc: Math.max(0, -Math.min(0, r.net_acc)), used_pct: r.limit_acc ? Math.max(0, -Math.min(0, r.net_acc)) / r.limit_acc : null, reset_utc: r.reset_utc}}); }
  };
  let sumCache = sum;
  const iv = setInterval(async () => { try { sumCache = await api('/api/summary'); applySum(sumCache); } catch {} }, 20000);
  return {
    onLive,
    onActivity(items) { acts = [...items, ...acts].slice(0, 50); renderFeed(); items.slice().reverse().forEach((a, i) => net.pulse(a.bot, a.counterpart, i * 350)); },
    destroy() { clearInterval(iv); net.stop(); tile.destroy(); }
  };
}

// ================================================================== LIVE
async function Live(pg) {
  pg.innerHTML = `
  <div class="page-title enter"><h1>Live trading</h1><span class="sub">MT5 · Capital Point demo</span></div>
  <div class="grid c3">
    <div class="card enter span2"><h3>BTCUSD <span id="tfseg" class="seg" style="margin:0 0 0 auto"></span><span id="c-chip"></span></h3>
      <div class="chart-wrap" id="lchart"></div><div class="legend" id="c-src"></div></div>
    <div class="card tilt enter"><h3>Account <span id="a-chip"></span></h3><dl class="kv" id="acct"></dl>
      <div style="margin-top:14px"><div class="muted" style="font-size:12px;display:flex;justify-content:space-between"><span>Daily loss allowance</span><span id="r-txt"></span></div>
      <div class="bar" style="margin-top:6px"><i id="r-bar" style="width:0"></i></div></div></div>
    <div class="card tilt enter span2"><h3>Open position &amp; management <span id="p-chip"></span></h3><div id="pos"></div></div>
    <div class="card tilt enter"><h3>Entry gates</h3><div id="gates"></div></div>
    <div class="card tilt enter"><h3>Working orders</h3><div id="ords"></div></div>
    <div class="card tilt enter"><h3>Timeframes</h3><div id="tfs"></div></div>
    <div class="card tilt enter"><h3>Market Observer feed</h3><div id="obs"></div></div>
    <div class="card tilt enter span2"><h3>Setup candidates (monitor)</h3><div id="cands" class="list"></div></div>
    <div class="card tilt enter"><h3>Monitor</h3><dl class="kv" id="mon"></dl></div>
  </div>`;
  let tf = 'M1', ch = null, posData = null, posSig = '';
  const tfs = ['M1', 'M5', 'M15'];
  $('#tfseg').innerHTML = tfs.map(t => `<button data-tf="${t}" class="${t === tf ? 'on' : ''}">${t}</button>`).join('');
  $('#tfseg').onclick = e => { const b = e.target.closest('button'); if (!b) return; tf = b.dataset.tf; $$('#tfseg button').forEach(x => x.classList.toggle('on', x === b)); loadCandles(); };
  const tfSec = {M1: 60, M5: 300, M15: 900};
  async function loadCandles() {
    const r = await api(`/api/candles?tf=${tf}&minutes=${tf === 'M1' ? 240 : tf === 'M5' ? 1440 : 4320}`);
    if (!ch) ch = makeChart($('#lchart'));
    ch.setBars(r.items || []); if (r.items?.length) ch.fit();
    $('#c-chip').innerHTML = chip(r.status || 'unavailable');
    $('#c-src').innerHTML = r.items?.length ? `<span>Source: ${esc(r.source)}</span><span>Last bar ${fmtDT(r.as_of)}</span><span>Right-edge histogram = volume profile (tick volume), gold = POC</span>`
      : `<span>${esc(r.reason || 'No candles available')}</span>`;
    if (!r.items?.length) $('#lchart').insertAdjacentHTML('beforeend', `<div style="position:absolute;inset:0;display:grid;place-items:center;z-index:4">${empty('No candles recorded yet', r.reason || '')}</div>`);
  }
  await loadCandles();
  const civ = setInterval(loadCandles, 60000);
  async function loadPos() { posData = await api('/api/positions'); renderPos(); }
  function renderPos() {
    const items = posData?.items || [];
    $('#p-chip').innerHTML = chip(posData?.status || 'unavailable');
    $('#pos').innerHTML = !items.length ? empty(posData?.status === 'unavailable' ? 'Position data unavailable' : 'Flat — no open position', posData?.service?.reason || '') :
      items.map(p => { const pl = p.plan?.plan || {}, st = p.plan?.state || {}; const R = st.R;
        const px = S.live?.data?.tick ? (p.side === 'BUY' ? S.live.data.tick.bid : S.live.data.tick.ask) : null;
        const rNow = R && px ? ((px - st.entry_fill) * (p.side === 'BUY' ? 1 : -1) / R) : null;
        return `<div style="display:flex;gap:10px;align-items:center;margin-bottom:10px">${sideB(p.side)}<div class="num" style="font-size:20px;font-weight:700">${num(p.volume, 2)} lots @ ${num(p.open, 1)}</div>
          <div style="margin-left:auto" class="num ${cls(p.pnl)}"><b style="font-size:20px">${money(p.pnl, S.cur, true)}</b></div></div>
          <div class="g2"><dl class="kv"><dt>Ticket</dt><dd>#${esc(p.ticket)}</dd><dt>Stop loss</dt><dd>${num(p.sl, 1)}</dd><dt>Take profit</dt><dd>${num(p.tp, 1)}</dd>
            <dt>R now</dt><dd class="${cls(rNow)}">${rNow == null ? '—' : rNow.toFixed(2) + 'R'}</dd></dl>
          <dl class="kv"><dt>Plan</dt><dd>${p.plan ? esc(p.plan.command_id) : '<span class="neg">none (unmanaged)</span>'}</dd><dt>TP1 / TP2</dt><dd>${num(pl.tp1, 1)} / ${num(pl.tp2, 1)}</dd>
            <dt>TP1 partial</dt><dd>${st.tp1_done ? '✓ done' : pl.partial_pct_at_tp1 != null ? pl.partial_pct_at_tp1 + '% pending' : '—'}</dd><dt>Breakeven</dt><dd>${st.be_done ? '✓ moved' : esc(pl.breakeven?.trigger || '—')}</dd>
            <dt>Trailing</dt><dd>${pl.trailing?.enabled ? esc(`${pl.trailing.tf} after ${pl.trailing.activate}`) : 'off'}</dd><dt>MFE / MAE</dt><dd>${st.max_fav_r != null ? st.max_fav_r + 'R / ' + st.min_r + 'R' : '—'}</dd></dl></div>
          ${pl.thesis ? `<div style="margin-top:10px"><div class="muted" style="font-size:12px">Thesis</div><div style="font-size:13.5px">${esc(pl.thesis)}</div></div>` : ''}
          ${pl.invalidation?.price ? `<div class="why">Invalidation: ${esc(pl.invalidation.trigger)} beyond ${num(pl.invalidation.price, 1)} ${esc((pl.invalidation.conditions || []).join('; '))}</div>` : ''}
          ${(p.mgmt_events || []).length ? `<div class="timeline" style="margin-top:12px">${p.mgmt_events.slice(0, 8).map(m => `<div class="ev"><div class="h">${esc(m.action)} ${m.ok ? '' : '<span class="neg">failed</span>'}</div><div class="s">${esc(fmtT(m.ts_utc))} Rome · ${esc(m.reason || '')}</div></div>`).join('')}</div>` : ''}
          <div style="margin-top:10px"><a class="btn" href="#/trade/${esc(p.ticket)}">Open trade view →</a></div>`; }).join('<hr style="border:0;border-top:1px solid var(--stroke);margin:14px 0">');
  }
  await loadPos();
  const piv = setInterval(() => { if ((posData?.items || []).length) loadPos().catch(() => {}); }, 5000);
  let lastBar = null;
  const onLive = lv => {
    const d = lv.data, st = statusOf(), ok = connState().ok && lv.service?.connected;
    if (!d) { $('#acct').innerHTML = `<dt>Status</dt><dd>${chip('unavailable')}</dd>`; return; }
    const a = d.account || {}, r = d.risk || {}; S.cur = a.currency || S.cur;
    $('#a-chip').innerHTML = chip(lv.fields?.account?.status || st);
    $('#acct').innerHTML = `<dt>Login</dt><dd>${esc(a.login ?? '—')} ${a.trade_mode === 0 || /demo/i.test(a.server || '') ? '<span class="tag">demo</span>' : ''}</dd>
      <dt>Balance</dt><dd>${money(a.balance, S.cur)}</dd><dt>Equity</dt><dd>${money(a.equity, S.cur)}</dd>
      <dt>Margin</dt><dd>${money(a.margin, S.cur)}</dd><dt>Free margin</dt><dd>${money(a.margin_free ?? a.free_margin, S.cur)}</dd>
      <dt>Today net</dt><dd class="${cls(r.net_acc)}">${r.verified ? money(r.net_acc, S.cur, true) : chip('unavailable', r.reason || '')}</dd>`;
    if (r.verified) { const used = Math.max(0, -Math.min(0, r.net_acc)), p = r.limit_acc ? used / r.limit_acc * 100 : 0;
      $('#r-bar').style.width = Math.min(100, p) + '%'; $('#r-txt').textContent = `${money(used, S.cur)} / ${money(r.limit_acc, S.cur)} used`; }
    else { $('#r-bar').style.width = '0'; $('#r-txt').innerHTML = chip('unavailable'); }
    const bl = d.entry_blocks || [];
    $('#gates').innerHTML = `<div style="margin-bottom:8px">${d.entries_allowed ? '<span class="state-pill good">Entries allowed</span>' : '<span class="state-pill bad">New entries blocked</span>'}</div>` +
      (bl.length ? bl.map(b => `<span class="tag">⛔ ${esc(BLOCK_TXT(b))}</span>`).join('') : '<span class="tag">✓ all gates open</span>') +
      `<div class="why">Trading ${d.trading_enabled ? 'enabled' : 'disabled'} in config · Algo button ${d.terminal?.algo_trading_button ? 'on' : 'off'} · spread median 10m ${d.spread_median_10m != null ? '$' + num(d.spread_median_10m, 1) : '—'}</div>`;
    const ords = d.orders || [];
    $('#ords').innerHTML = ords.length ? `<div class="list">${ords.map(o => `<div class="row"><div class="grow"><div class="t1">#${esc(o.ticket)} · ${esc(o.type)} · ${num(o.volume, 2)} @ ${num(o.price, 1)}</div><div class="t2">SL ${num(o.sl, 1)} · TP ${num(o.tp, 1)}</div></div></div>`).join('')}</div>` : empty('No working orders');
    const tfo = d.tf || {};
    $('#tfs').innerHTML = Object.keys(tfo).length ? `<table class="t"><tr><th>TF</th><th>Bias</th><th>ATR</th><th>EMA20</th><th>Hi/Lo 20</th></tr>${Object.entries(tfo).filter(([, v]) => v).map(([k, v]) =>
      `<tr><td>${esc(k)}</td><td class="${v.bias === 'up' ? 'pos' : v.bias === 'down' ? 'neg' : ''}">${esc(v.bias || '—')}</td><td>${num(v.atr, 1)}</td><td>${num(v.ema20, 0)}</td><td>${num(v.hi20, 0)}/${num(v.lo20, 0)}</td></tr>`).join('')}</table>` : empty('No timeframe data');
    const nt = d.ntfy || {}, oo = d.observer_offset;
    $('#obs').innerHTML = (Object.keys(nt).length ? `<div class="list">${Object.entries(nt).map(([t, m]) => `<div class="row"><div class="grow"><div class="t1">${esc(m.title || t)}</div><div class="t2">${esc(t)} · ${esc(fmtDT(m.time_utc))} (${esc(ago(m.time_utc))})</div></div></div>`).join('')}</div>` : empty('No observer messages received since monitor start')) +
      (oo ? `<div class="why">Observer − MT5 offset: <b>${num(oo.offset_usd, 1)} USD</b> (msg ${esc(fmtT(oo.msg_time_utc))} Rome). Observer levels are converted before use.</div>` : '');
    const cs = d.candidates || [];
    $('#cands').innerHTML = cs.length ? cs.map(c => `<div class="row"><div class="grow"><div class="t1">${esc(c.trigger)}</div><div class="t2">${esc(Object.entries(c).filter(([k]) => !['trigger', 'ts_utc', 'zone'].includes(k)).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · '))}</div></div><div class="muted" style="font-size:11px">${esc(fmtT(c.ts_utc))}</div></div>`).join('') : empty('No setup candidates recently');
    const m = d.monitor || {};
    $('#mon').innerHTML = `<dt>Status</dt><dd>${chip(st)}</dd><dt>Updated</dt><dd>${esc(fmtT(lv.as_of))} (${esc(lv.age_s ?? '—')}s)</dd><dt>PID</dt><dd>${esc(m.pid ?? '—')}</dd><dt>Started</dt><dd>${esc(fmtDT(m.started_utc))}</dd>
      <dt>Loops / errors</dt><dd>${esc(m.loops ?? '—')} / ${esc(m.errors ?? '—')}</dd><dt>MT5 ping</dt><dd>${d.terminal?.ping_ms != null ? d.terminal.ping_ms + ' ms' : '—'}</dd>
      <dt>Outbox</dt><dd>${esc(d.events?.outbox_pending ?? '—')} pending</dd><dt>Server offset</dt><dd>${esc(d.server_offset_s ?? '—')}s (${esc(d.server_offset_src || '—')})</dd>`;
    // forming bar from the live bid (real tick), only while live
    const tk = d.tick;
    if (ch && tk && ok && lv.fields?.tick?.status === 'live' && tk.time_utc) {
      const t = Math.floor(new Date(tk.time_utc).getTime() / 1000), bt = t - t % tfSec[tf];
      if (!lastBar || lastBar.t !== bt) lastBar = {t: bt, o: tk.bid, h: tk.bid, l: tk.bid, c: tk.bid, v: 0};
      lastBar.h = Math.max(lastBar.h, tk.bid); lastBar.l = Math.min(lastBar.l, tk.bid); lastBar.c = tk.bid;
      ch.updateLast(lastBar);
    }
    const sig = JSON.stringify((d.positions || []).map(p => [p.ticket, p.sl, p.tp, p.volume]));
    if (sig !== posSig) { posSig = sig; loadPos().catch(() => {}); } else if (posData) { posData.items.forEach(p => { const q = (d.positions || []).find(x => x.ticket === p.ticket); if (q) p.pnl = q.pnl; }); posData.status = st; renderPos(); }
  };
  return {onLive, destroy() { clearInterval(civ); clearInterval(piv); ch?.destroy(); }};
}

// ================================================================== TRADES
async function Trades(pg) {
  pg.innerHTML = `<div class="page-title enter"><h1>Trade history</h1><span class="sub" id="t-sub"></span></div>
  <div class="card enter" style="margin-bottom:12px"><input class="inp" id="tq" placeholder="Search ticket, plan id, thesis, exit reason…" type="search">
    <div class="seg" id="tf" style="margin:10px 0 0">${[['', 'All'], ['open', 'Open'], ['win', 'Wins'], ['loss', 'Losses'], ['BUY', 'Buys'], ['SELL', 'Sells']].map(([k, l], i) => `<button data-k="${k}" class="${i ? '' : 'on'}">${l}</button>`).join('')}</div></div>
  <div class="list" id="tl"></div><div style="text-align:center;margin:14px"><button class="btn" id="more" hidden>Load more</button></div>`;
  let page = 1, filt = '', q = '', timer;
  async function load(reset) {
    if (reset) { page = 1; $('#tl').innerHTML = ''; }
    const p = new URLSearchParams({page, page_size: 25}); if (q) p.set('q', q);
    if (filt === 'BUY' || filt === 'SELL') p.set('side', filt); else if (filt) p.set('outcome', filt);
    const r = await api('/api/trades?' + p);
    if (r.status === 'unavailable') { $('#tl').innerHTML = `<div class="card">${empty('Trade history unavailable', r.reason)}</div>`; $('#t-sub').innerHTML = chip('unavailable'); return; }
    $('#t-sub').innerHTML = `${r.total} trade${r.total === 1 ? '' : 's'} · ${chip('historical')}`;
    if (!r.total) { $('#tl').innerHTML = `<div class="card">${empty(q || filt ? 'No trades match' : 'No trades yet', q || filt ? '' : 'The first trade HM opens appears here automatically, with full replay.')}</div>`; $('#more').hidden = true; return; }
    $('#tl').insertAdjacentHTML('beforeend', r.items.map((t, i) => `<a class="row enter" style="animation-delay:${i * 25}ms" href="#/trade/${esc(t.id)}">${sideB(t.side)}
      <div class="grow"><div class="t1 num">#${esc(t.ticket)} · ${num(t.volume, 2)} @ ${num(t.entry, 1)}${t.close_price != null ? ` → ${num(t.close_price, 1)}` : ''}</div>
      <div class="t2">${esc(fmtDT(t.opened_utc))} · ${esc(dur(t.duration_s))}${t.close_reason ? ' · ' + esc(t.close_reason) : ''}${t.managed ? '' : ' · unmanaged'}</div></div>
      <div style="text-align:right" class="num">${t.state === 'open' ? chip('live', 'open') : `<div class="${cls(t.net_profit_acc ?? t.points_usd_per_btc)}" style="font-weight:700">${t.net_profit_acc != null ? money(t.net_profit_acc, S.cur, true) : t.points_usd_per_btc != null ? (t.points_usd_per_btc > 0 ? '+' : '') + num(t.points_usd_per_btc, 1) + ' $/BTC' : '—'}</div>
      <div class="muted" style="font-size:11.5px">${t.result_r != null ? t.result_r + 'R' : esc(t.state)}</div>`}</div></a>`).join(''));
    $('#more').hidden = page * 25 >= r.total;
  }
  $('#tq').oninput = e => { clearTimeout(timer); timer = setTimeout(() => { q = e.target.value.trim(); load(true); }, 300); };
  $('#tf').onclick = e => { const b = e.target.closest('button'); if (!b) return; filt = b.dataset.k; $$('#tf button').forEach(x => x.classList.toggle('on', x === b)); load(true); };
  $('#more').onclick = () => { page++; load(false); };
  await load(true);
  return {};
}

// ================================================================== TRADE DETAIL + REPLAY
async function Trade(pg, id) {
  const r = await api('/api/trades/' + encodeURIComponent(id));
  if (r.status === 'not_found') { pg.innerHTML = `<div class="card">${empty('Trade not found', '#' + id)}</div>`; return {}; }
  if (r.status === 'unavailable') { pg.innerHTML = `<div class="card">${empty('Trade data unavailable', r.reason)}</div>`; return {}; }
  const t = r.trade, c = S.cur, ex = r.excursion, pl = r.plan || {};
  const res = t.net_profit_acc;
  const verdict = r.review;
  pg.innerHTML = `
  <div class="page-title enter"><a class="btn" href="#/trades">←</a><h1 style="margin-left:6px">${sideB(t.side)} #${esc(t.ticket)}</h1><span class="sub">${t.state === 'open' ? chip('live', 'open') : chip('historical', t.state)}</span></div>
  <div class="grid c4">
    <div class="card enter span3"><h3>Replay · ${esc(r.candles.tf)} <span>${chip(r.candles.status)}</span></h3>
      <div class="chart-wrap" id="rchart"></div>
      <div class="replay"><button class="btn pri" id="play">▶ Replay</button><input type="range" id="scrub" min="0" max="0" value="0"><select class="btn" id="spd"><option value="1">1×</option><option value="3" selected>3×</option><option value="8">8×</option><option value="20">20×</option></select><span class="muted num" id="rt" style="font-size:12px"></span></div>
      <div class="legend"><span><i style="background:#ff5f7e"></i>Stop loss (steps = moves)</span><span><i style="background:#2ee6a6"></i>Take profit</span><span><i style="background:#a99bff"></i>Entry</span><span><i style="background:rgba(126,166,255,.6)"></i>Volume profile</span><span><i style="background:#ffc145"></i>POC</span></div>
      <div class="why">${esc(r.candles.source || r.candles.reason || '')}</div></div>
    <div class="card tilt enter kpi m2"><div class="lab">Result</div><div class="val num ${cls(res ?? t.points_usd_per_btc)}">${res != null ? money(res, c, true) : t.state === 'open' ? 'Open' : '—'}</div>
      <div class="foot">${t.points_usd_per_btc != null ? `${t.points_usd_per_btc > 0 ? '+' : ''}${num(t.points_usd_per_btc, 1)} $/BTC` : ''}${t.result_r != null ? ` · ${t.result_r}R` : ''}</div>
      <dl class="kv" style="margin-top:12px"><dt>Entry</dt><dd>${num(t.entry, 1)}</dd><dt>Exit</dt><dd>${num(t.close_price, 1)}</dd><dt>Volume</dt><dd>${num(t.volume, 2)}</dd><dt>Initial SL</dt><dd>${num(t.initial_sl, 1)}</dd><dt>TP1 / TP2</dt><dd>${num(t.tp1, 1)} / ${num(t.tp2, 1)}</dd>
      <dt>Exit reason</dt><dd>${esc(t.close_reason || '—')}</dd><dt>Opened</dt><dd>${esc(fmtDT(t.opened_utc))}</dd><dt>Closed</dt><dd>${esc(fmtDT(t.closed_utc))}</dd><dt>Duration</dt><dd>${esc(dur(t.duration_s))}</dd></dl></div>
    <div class="card tilt enter span2"><h3>Entry reason</h3>${pl.thesis ? `<div style="font-size:14px">${esc(pl.thesis)}</div>` : empty('No thesis recorded', t.managed ? '' : 'Trade was not opened through an HM plan')}
      ${pl.invalidation?.price ? `<div class="why">Invalidation: ${esc(pl.invalidation.trigger)} beyond ${num(pl.invalidation.price, 1)}${(pl.invalidation.conditions || []).length ? ' · ' + esc(pl.invalidation.conditions.join('; ')) : ''}</div>` : ''}
      ${(r.decisions || []).length ? `<div class="list" style="margin-top:10px">${r.decisions.map(d => `<div class="row"><div class="grow"><div class="t1">${esc(d.kind)} ${esc(d.side || '')}</div><div class="t2">${esc(String(d.detail).slice(0, 300))}</div></div><div class="muted" style="font-size:11px">${esc(fmtT(d.ts_utc))}</div></div>`).join('')}</div>` : ''}</div>
    <div class="card tilt enter kpi"><div class="lab">Confidence</div><div class="val">${r.confidence != null ? esc(r.confidence <= 1 ? Math.round(r.confidence * 100) + '%' : r.confidence) : '—'}</div><div class="foot">${r.confidence == null ? 'not recorded in plan / bot log' : 'HM plan'}</div></div>
    <div class="card tilt enter kpi"><div class="lab">MAE / MFE</div><div class="val sm num"><span class="neg">${ex ? '−' + num(ex.mae_usd_per_btc, 1) : '—'}</span> / <span class="pos">${ex ? '+' + num(ex.mfe_usd_per_btc, 1) : '—'}</span> <span class="muted" style="font-size:12px">$/BTC</span></div>
      <div class="foot">${ex?.mae_usd != null ? `${money(-ex.mae_usd, 'USD')} / ${money(ex.mfe_usd, 'USD', true)} on ${num(t.volume, 2)} lots · ` : ''}engine ${t.mae_r != null ? t.mae_r + 'R / ' + t.mfe_r + 'R' : '—'}</div></div>
    <div class="card tilt enter span2"><h3>Handled correctly? ${verdict ? '' : chip('unavailable')}</h3>${verdict ? `<div class="state-pill ${verdict.verdict === 'correct' ? 'good' : verdict.verdict === 'incorrect' ? 'bad' : ''}">${esc(verdict.verdict || 'reviewed')}</div><div style="margin-top:8px;font-size:13.5px">${esc(verdict.summary || '')}</div><div class="why">${esc(verdict.by)} · ${esc(fmtDT(verdict.ts_utc))}</div>${verdict.body ? `<div style="margin-top:8px">${md(verdict.body)}</div>` : ''}` : empty('No post-trade review logged yet', 'HM/System Auditor write kind="review" to bots_activity')}</div>
    <div class="card tilt enter span2"><h3>What HM learned</h3>${(r.lessons || []).length ? `<div class="list">${r.lessons.map(actRow).join('')}</div>` : empty('No lesson logged for this trade')}</div>
    <div class="card tilt enter span2"><h3>Bot assessments ${r.disagreement ? '<span class="chip delayed">disagreement</span>' : ''}</h3>${(r.bot_assessments || []).length ? `<div class="list">${r.bot_assessments.map(a => actRow({...a, summary: `${a.side ? a.side + ' · ' : ''}${a.confidence != null ? 'conf ' + a.confidence + ' · ' : ''}${a.summary || ''}`})).join('')}</div>` : empty('No bot assessments linked to this trade', r.bots_activity_status === 'unavailable' ? r.bots_activity_reason : '')}</div>
    <div class="card tilt enter span2"><h3>Management events</h3>${(r.mgmt_events || []).length ? `<div class="timeline">${r.mgmt_events.map(m => `<div class="ev"><div class="h">${esc(m.action)} ${m.ok ? '' : '<span class="neg">failed</span>'}</div><div class="s">${esc(fmtDT(m.ts_utc))} · ${esc(m.reason || '')}</div></div>`).join('')}</div>` : empty('No management events')}
      ${(r.sltp_history || []).length > 1 ? `<table class="t" style="margin-top:10px"><tr><th>Time (Rome)</th><th>SL</th><th>TP</th><th>Vol</th></tr>${r.sltp_history.map(h => `<tr><td>${esc(fmtT(h.ts_utc))}</td><td>${num(h.sl, 1)}</td><td>${num(h.tp, 1)}</td><td>${num(h.volume, 2)}</td></tr>`).join('')}</table>` : ''}</div>
    <div class="card tilt enter span2"><h3>News</h3>${(r.news || []).length ? `<div class="list">${r.news.map(actRow).join('')}</div>` : empty('No news logged around this trade')}</div>
    <div class="card tilt enter span2"><h3>Observer signals during trade</h3>${(r.observer_messages || []).length ? `<div class="list">${r.observer_messages.map(o => `<div class="row"><div class="grow"><div class="t1">${esc(o.title)}</div><div class="t2">${esc(o.topic)}${o.offset_usd != null ? ' · offset ' + num(o.offset_usd, 1) : ''}</div></div><div class="muted" style="font-size:11px">${esc(fmtT(o.time_utc))}</div></div>`).join('')}</div>` : empty('None')}</div>
    <div class="card tilt enter span2"><h3>Executions</h3>${(r.executions || []).length ? `<table class="t"><tr><th>Time</th><th>Action</th><th>Vol</th><th>Fill</th><th>Slip</th><th>Ret</th></tr>${r.executions.map(e => `<tr><td>${esc(fmtT(e.ts_utc))}</td><td>${esc(e.action)}</td><td>${num(e.fill_volume ?? e.req_volume, 2)}</td><td>${num(e.fill_price, 1)}</td><td>${num(e.slippage, 1)}</td><td>${esc(e.retcode_text || e.retcode || '')}</td></tr>`).join('')}</table>` : empty('No executions recorded')}
      ${(r.incidents || []).length ? `<div class="why" style="margin-top:8px">${r.incidents.length} incident(s) during trade: ${esc(r.incidents.map(i => i.kind).join(', '))}</div>` : ''}</div>
  </div>`;
  // --- replay chart
  const bars = r.candles.items || [];
  if (!bars.length) { $('#rchart').innerHTML = `<div style="display:grid;place-items:center;height:100%">${empty('No candles for replay', r.candles.reason)}</div>`; return {}; }
  const ch = makeChart($('#rchart'));
  const tfS = r.candles.tf_s, tOpen = Math.floor(new Date(t.opened_utc) / 1000), tClose = t.closed_utc ? Math.floor(new Date(t.closed_utc) / 1000) : null;
  const barT = x => x - x % tfS, times = bars.map(b => b.t), lastT = times[times.length - 1];
  const ep = s => Math.floor(new Date(s) / 1000);
  const slCh = [], tpCh = [];
  if (t.initial_sl) slCh.push({t: tOpen, v: t.initial_sl});
  const tp0 = (r.sltp_history[0] || {}).tp || pl.broker_tp || t.tp1; if (tp0) tpCh.push({t: tOpen, v: tp0});
  for (const h of r.sltp_history || []) { if (h.sl) slCh.push({t: ep(h.ts_utc), v: h.sl}); if (h.tp) tpCh.push({t: ep(h.ts_utc), v: h.tp}); }
  slCh.sort((a, b) => a.t - b.t); tpCh.sort((a, b) => a.t - b.t);
  const endT = tClose || lastT;
  const slPts = stepPoints(slCh, times, tOpen, endT), tpPts = stepPoints(tpCh, times, tOpen, endT);
  const slS = slPts.length ? ch.stepLine([], '#ff5f7e', 'SL') : null, tpS = tpPts.length ? ch.stepLine([], '#2ee6a6', 'TP') : null;
  const tp1S = t.tp1 && pl.tp2 ? ch.stepLine([], 'rgba(46,230,166,.5)', 'TP1', 1) : null;
  const tp1Pts = tp1S ? times.filter(x => x >= barT(tOpen) && x <= endT).map(x => ({time: x, value: t.tp1})) : [];
  const markers = [];
  if (t.entry) markers.push({time: barT(tOpen), position: t.side === 'BUY' ? 'belowBar' : 'aboveBar', color: '#a99bff', shape: t.side === 'BUY' ? 'arrowUp' : 'arrowDown', text: `${t.side} ${num(t.entry, 1)}`});
  for (const e of r.executions || []) if (String(e.action).startsWith('partial_close') && e.fill_price) markers.push({time: barT(ep(e.ts_utc)), position: 'aboveBar', color: '#ffc145', shape: 'circle', text: `partial ${num(e.fill_volume, 2)}`});
  if (tClose && t.close_price) markers.push({time: barT(tClose), position: t.side === 'BUY' ? 'aboveBar' : 'belowBar', color: (t.points_usd_per_btc || 0) >= 0 ? '#2ee6a6' : '#ff5f7e', shape: 'square', text: `exit ${num(t.close_price, 1)}`});
  markers.sort((a, b) => a.time - b.time);
  if (t.entry) ch.candles.createPriceLine({price: t.entry, color: 'rgba(169,155,255,.8)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'entry'});
  const show = upTo => {
    ch.showUpTo(upTo);
    slS?.setData(slPts.filter(p => p.time <= upTo)); tpS?.setData(tpPts.filter(p => p.time <= upTo)); tp1S?.setData(tp1Pts.filter(p => p.time <= upTo));
    ch.candles.setMarkers(markers.filter(m => m.time <= upTo));
    $('#rt').textContent = fmtT(upTo) + ' Rome';
  };
  ch.setBars(bars); show(lastT); ch.fit();
  const scrub = $('#scrub'); scrub.max = bars.length - 1; scrub.value = bars.length - 1;
  scrub.oninput = () => { stop(); show(times[+scrub.value]); };
  let timer = null;
  const stop = () => { clearInterval(timer); timer = null; $('#play').textContent = '▶ Replay'; };
  $('#play').onclick = () => {
    if (timer) return stop();
    let i = +scrub.value >= bars.length - 1 ? Math.max(0, times.findIndex(x => x >= barT(tOpen)) - 25) : +scrub.value;
    $('#play').textContent = '❚❚ Pause';
    timer = setInterval(() => { if (i >= bars.length - 1) return stop(); i++; scrub.value = i; show(times[i]); }, 600 / +$('#spd').value);
  };
  return {destroy() { stop(); ch.destroy(); }};
}

// ================================================================== BOTS
async function Bots(pg, name) {
  const list = await api('/api/bots');
  const names = (list.items || []).map(b => b.name);
  name = names.includes(name) ? name : names[0];
  pg.innerHTML = `<div class="page-title enter"><h1>Bots</h1><span class="sub">${list.status === 'unavailable' ? chip('unavailable') : chip('historical')}</span></div>
    ${list.status === 'unavailable' ? `<div class="banner warn"><div><b>Bot activity is not logged yet</b>${esc(list.reason || '')}. Each bot page fills in automatically once bots_activity records exist.</div></div>` : ''}
    <div class="seg" id="bseg">${names.map(n => `<button data-n="${esc(n)}" class="${n === name ? 'on' : ''}" style="${n === name ? '' : `border-color:${BOT_COLORS[n]}44`}">${esc(n)}</button>`).join('')}</div>
    <div id="bot"></div>`;
  $('#bseg').onclick = e => { const b = e.target.closest('button'); if (b) location.hash = '#/bots/' + encodeURIComponent(b.dataset.n); };
  $('#bseg .on')?.scrollIntoView({inline: 'center', block: 'nearest'});
  const meta = list.items.find(b => b.name === name) || {};
  const d = await api('/api/bots/' + encodeURIComponent(name));
  const sec = (title, items, txt) => `<div class="card tilt enter"><h3>${title}</h3>${(items || []).length ? `<div class="list">${items.slice(0, 12).map(actRow).join('')}</div>` : empty(txt)}</div>`;
  const svc = d.service || {};
  $('#bot').innerHTML = `<div class="grid c2">
    <div class="card tilt enter span2"><div style="display:flex;gap:14px;align-items:center">${avatar(name).replace('class="av"', 'class="av" style="width:52px;height:52px;border-radius:16px;font-size:17px;background:' + (BOT_COLORS[name] || '#9aa') + '"')}
      <div class="grow"><div style="font-size:20px;font-weight:700">${esc(name)}</div><div class="muted" style="font-size:13px">${esc(meta.role || '')}</div></div>
      <div style="text-align:right">${chip(meta.status || 'unavailable', meta.activity_state || '')}<div class="why">${meta.last_activity_utc ? 'last ' + esc(ago(meta.last_activity_utc)) : 'no activity logged'}</div></div></div>
      <dl class="kv" style="margin-top:14px"><dt>Current task</dt><dd>${esc(d.current_task?.summary || meta.current_task || '—')}</dd><dt>Events (24h)</dt><dd>${esc(meta.events_24h ?? '—')}</dd><dt>Errors (24h)</dt><dd class="${meta.errors_24h ? 'neg' : ''}">${esc(meta.errors_24h ?? '—')}</dd>
      ${meta.last_decision ? `<dt>Last service decision</dt><dd>${esc(meta.last_decision.kind)} ${esc(meta.last_decision.side || '')} · ${esc(fmtDT(meta.last_decision.ts_utc))}</dd>` : ''}</dl></div>
    ${sec('Latest observations', d.observations, 'No observations logged')}
    ${sec('Conversations', d.conversations, 'No conversations logged')}
    ${sec('Decisions &amp; assessments', d.decisions, 'No decisions logged')}
    ${sec('Errors', d.errors, 'No errors logged')}
    ${svc.service_decisions ? `<div class="card tilt enter"><h3>Service decisions (SQLite)</h3>${svc.service_decisions.length ? `<div class="list">${svc.service_decisions.slice(0, 12).map(x => `<div class="row"><div class="grow"><div class="t1">${esc(x.kind)} ${esc(x.side || '')}</div><div class="t2">${esc(String(x.detail || '').slice(0, 200))}</div></div><div class="muted" style="font-size:11px">${esc(fmtDT(x.ts_utc))}</div></div>`).join('')}</div>` : empty('No decisions recorded')}</div>` : ''}
    ${svc.commands ? `<div class="card tilt enter"><h3>Commands</h3>${svc.commands.length ? `<table class="t"><tr><th>Time</th><th>Cmd</th><th>Side</th><th>Status</th></tr>${svc.commands.slice(0, 15).map(x => `<tr><td>${esc(fmtT(x.ts_utc))}</td><td>${esc(x.mode || '')} ${esc(x.order_type || '')}</td><td>${esc(x.side || '')}</td><td>${esc(x.status || '')}</td></tr>`).join('')}</table>` : empty('No commands')}</div>` : ''}
    ${svc.service_errors ? `<div class="card tilt enter"><h3>Service incidents (warn/critical)</h3>${svc.service_errors.length ? `<div class="list">${svc.service_errors.slice(0, 12).map(x => `<div class="row"><div class="grow"><div class="t1"><span class="${x.severity === 'critical' ? 'neg' : ''}">${esc(x.severity)}</span> · ${esc(x.kind)}</div><div class="t2">${esc(String(x.detail || '').slice(0, 160))}</div></div><div class="muted" style="font-size:11px">${esc(fmtDT(x.ts_utc))}</div></div>`).join('')}</div>` : empty('No incidents')}</div>` : ''}
    ${svc.ntfy_messages ? `<div class="card tilt enter span2"><h3>ntfy messages stored by monitor</h3>${svc.ntfy_messages.length ? `<div class="list">${svc.ntfy_messages.slice(0, 15).map(x => `<div class="row"><div class="grow"><div class="t1">${esc(x.title || x.topic)}</div><div class="t2">${esc(String(x.message || '').slice(0, 220))}</div></div><div class="muted" style="font-size:11px">${esc(fmtDT(x.time_utc))}</div></div>`).join('')}</div>` : empty('None stored')}</div>` : ''}
    <div class="card tilt enter span2"><h3>History <span class="muted" style="text-transform:none;letter-spacing:0">${esc(d.total ?? 0)} events</span></h3>${(d.history || []).length ? `<div class="list">${d.history.map(actRow).join('')}</div>` : empty('No history', d.reason || '')}</div>
  </div>`;
  return {onActivity(items) { if (items.some(a => a.bot === name || a.counterpart === name)) route(); }};
}

// ================================================================== AUDIT
async function Audit(pg) {
  let kind = 'daily', key = null;
  const romeToday = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Rome'}).format(new Date());
  pg.innerHTML = `<div class="page-title enter"><h1>Audit</h1><span class="sub" id="au-sub"></span></div>
  <div class="card enter" style="margin-bottom:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><div class="seg" id="ak" style="margin:0"><button data-k="daily" class="on">Daily</button><button data-k="weekly">Weekly</button></div>
    <div style="margin-left:auto;display:flex;gap:6px;align-items:center"><button class="btn" id="prev">‹</button><b id="plab" class="num"></b><button class="btn" id="next">›</button></div></div><div id="au"></div>`;
  const shift = n => {
    if (kind === 'daily') { const d = new Date((key || romeToday()) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); key = d.toISOString().slice(0, 10); }
    else { const [y, w] = (key || cur.period.key).split('-W').map(Number); const d = new Date(Date.UTC(y, 0, 4)); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + (w - 1 + n) * 7);
      const th = new Date(d); th.setUTCDate(d.getUTCDate() + 3); const yy = th.getUTCFullYear(); const j4 = new Date(Date.UTC(yy, 0, 4));
      const wk = 1 + Math.round(((th - j4) / 864e5 - 3 + ((j4.getUTCDay() + 6) % 7)) / 7); key = `${yy}-W${String(wk).padStart(2, '0')}`; }
    load();
  };
  let cur = null;
  async function load() {
    const r = cur = await api(`/api/audit/${kind}` + (key ? (kind === 'daily' ? '?date=' : '?week=') + key : ''));
    if (r.status === 'unavailable') { $('#au').innerHTML = `<div class="card">${empty('Audit data unavailable', r.reason)}</div>`; return; }
    $('#plab').textContent = r.period.key; $('#au-sub').innerHTML = chip('historical', 'Europe/Rome periods');
    const s = r.computed, cc = S.cur;
    $('#au').innerHTML = `<div class="grid c4">
      <div class="card tilt enter kpi"><div class="lab">Net P&amp;L</div><div class="val num ${cls(s.net_acc)}">${s.trades ? money(s.net_acc, cc, true) : '—'}</div><div class="foot">${s.trades || 0} closed trades</div></div>
      <div class="card tilt enter kpi"><div class="lab">Win rate</div><div class="val num">${s.win_rate == null ? '—' : pct(s.win_rate)}</div><div class="foot">${s.wins ?? 0}W / ${s.losses ?? 0}L</div></div>
      <div class="card tilt enter kpi"><div class="lab">Avg R · PF</div><div class="val num sm">${s.avg_r ?? '—'}R · ${s.profit_factor ?? '—'}</div><div class="foot">profit factor</div></div>
      <div class="card tilt enter kpi"><div class="lab">Max drawdown</div><div class="val num sm neg">${s.trades ? money(-s.max_drawdown_acc, cc) : '—'}</div><div class="foot">closed-trade equity</div></div>
      ${kind === 'weekly' ? `<div class="card tilt enter span2"><h3>By day</h3>${dayBars(r.by_day, cc)}</div>` : ''}
      <div class="card tilt enter span2"><h3>Audit report ${chip(r.report_status)}</h3>${r.report ? `<div class="why" style="margin:-4px 0 8px">${esc(r.report.name)} · ${esc(fmtDT(r.report.mtime_utc))}</div>${typeof r.report.content === 'string' ? md(r.report.content) : `<pre class="md">${esc(JSON.stringify(r.report.content, null, 1))}</pre>`}` : empty('No audit report for this period', r.report_reason)}</div>
      <div class="card tilt enter span2"><h3>Trades</h3>${r.trades.length ? `<div class="list">${r.trades.map(t => `<a class="row" href="#/trade/${esc(t.id)}">${sideB(t.side)}<div class="grow"><div class="t1">#${esc(t.ticket)} · ${esc(t.close_reason || '')}</div><div class="t2">${esc(fmtDT(t.closed_utc))}</div></div><div class="num ${cls(t.net_profit_acc)}">${money(t.net_profit_acc, cc, true)}</div></a>`).join('')}</div>` : empty('No closed trades in this period')}</div>
      <div class="card tilt enter"><h3>Incidents</h3>${r.incidents.length ? `<table class="t"><tr><th>Severity</th><th>Kind</th><th>#</th></tr>${r.incidents.map(i => `<tr><td class="${i.severity === 'critical' ? 'neg' : ''}">${esc(i.severity)}</td><td>${esc(i.kind)}</td><td>${i.n}</td></tr>`).join('')}</table>` : empty('No incidents')}</div>
      <div class="card tilt enter"><h3>Reviews</h3>${r.reviews.length ? `<div class="list">${r.reviews.map(actRow).join('')}</div>` : empty('No reviews logged')}</div>
      <div class="card tilt enter span2"><h3>Service audit log</h3>${r.service_audit_log.length ? `<table class="t"><tr><th>Time</th><th>Kind</th><th>Detail</th></tr>${r.service_audit_log.slice(0, 40).map(a => `<tr><td>${esc(fmtT(a.ts_utc))}</td><td>${esc(a.kind)}</td><td style="max-width:420px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a.detail)}</td></tr>`).join('')}</table>` : empty('No service audit entries')}</div>
    </div>`;
    tilt(pg);
  }
  $('#ak').onclick = e => { const b = e.target.closest('button'); if (!b) return; kind = b.dataset.k; key = null; $$('#ak button').forEach(x => x.classList.toggle('on', x === b)); load(); };
  $('#prev').onclick = () => shift(-1); $('#next').onclick = () => shift(1);
  await load();
  return {};
}
function dayBars(days, cc) {
  if (!days?.length) return empty('No data');
  const mx = Math.max(1, ...days.map(d => Math.abs(d.net_acc || 0)));
  return `<div style="display:flex;gap:8px;align-items:flex-end;height:130px;padding-top:10px">${days.map(d => { const v = d.net_acc || 0, h = Math.abs(v) / mx * 90;
    return `<div style="flex:1;text-align:center;font-size:10.5px;color:var(--ink3)"><div class="num ${cls(v)}" style="font-size:10.5px">${d.trades ? money(v, cc, true) : ''}</div>
      <div style="height:${Math.max(3, h)}px;margin:4px auto;width:70%;border-radius:8px;background:${v > 0 ? 'linear-gradient(var(--buy),rgba(46,230,166,.2))' : v < 0 ? 'linear-gradient(var(--sell),rgba(255,95,126,.2))' : 'rgba(255,255,255,.1)'}"></div>${esc(fmtD(d.date + 'T12:00:00Z').split(' ')[0])}<br>${d.trades || 0}</div>`; }).join('')}</div>`;
}

// ================================================================== GROWTH
// Equity / growth for Today, This week or a custom range. Computed in the browser from real rows only:
// closed trades with their MT5 net result (account currency), the current MT5 balance/equity (live) and recorded balance samples.
const romeDay = v => new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Rome'}).format(toDateG(v));
const toDateG = v => v instanceof Date ? v : new Date(v);
function tzOffMs(d) {
  const p = new Intl.DateTimeFormat('en-US', {timeZone: 'Europe/Rome', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'}).formatToParts(d);
  const g = t => +p.find(x => x.type === t).value;
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(d.getTime() / 1000) * 1000;
}
const romeStartMs = ds => { const t = Date.parse(ds + 'T00:00:00Z'); return t - tzOffMs(new Date(t)); };
const addDays = (ds, n) => { const d = new Date(ds + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function isoWeekKey(ds) {
  const d = new Date(ds + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  const y = d.getUTCFullYear(), j4 = new Date(Date.UTC(y, 0, 4));
  return `${y}-W${String(1 + Math.round(((d - j4) / 864e5 - 3 + ((j4.getUTCDay() + 6) % 7)) / 7)).padStart(2, '0')}`;
}
async function Growth(pg) {
  const today = romeDay(new Date());
  const monday = addDays(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7));
  let preset = 'day', from = today, to = today, bucket = 'day', G = null;
  pg.innerHTML = `<div class="page-title enter"><h1>Growth</h1><span class="sub" id="g-sub"></span></div>
  <div class="card enter" style="margin-bottom:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
    <div class="seg" id="gp" style="margin:0"><button data-k="day" class="on">Daily</button><button data-k="week">Weekly</button><button data-k="custom">Custom</button></div>
    <div id="gcr" hidden style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><input class="inp" type="date" id="gf" style="width:auto;padding:7px 10px"><span class="muted">→</span><input class="inp" type="date" id="gt" style="width:auto;padding:7px 10px"></div>
    <div class="seg" id="gb" style="margin:0 0 0 auto"><button data-k="day" class="on">Per day</button><button data-k="week">Per week</button></div></div>
  <div id="g"></div>`;
  $('#gf').value = addDays(today, -29); $('#gt').value = today; $('#gf').max = $('#gt').max = today;
  $$('#gp button').forEach(b => b.onclick = () => { $$('#gp button').forEach(x => x.classList.toggle('on', x === b)); preset = b.dataset.k; $('#gcr').hidden = preset !== 'custom'; $('#gcr').style.display = preset === 'custom' ? 'flex' : 'none'; draw(); });
  $('#gcr').style.display = 'none';
  $$('#gb button').forEach(b => b.onclick = () => { $$('#gb button').forEach(x => x.classList.toggle('on', x === b)); bucket = b.dataset.k; draw(); });
  ['#gf', '#gt'].forEach(id => $(id).onchange = draw);
  function draw() {
    const cc = (G && G.currency) || S.cur;
    if (preset === 'day') { from = to = today; } else if (preset === 'week') { from = monday; to = today; }
    else { from = $('#gf').value || today; to = $('#gt').value || today; if (from > to) [from, to] = [to, from]; }
    const el = $('#g'); if (!el) return;
    if (!G || G.status === 'unavailable') { el.innerHTML = `<div class="card">${empty('Growth data unavailable', G?.reason || 'not mirrored yet')}</div>`; return; }
    const lv = S.live, acc = lv?.data?.account || null, lst = lv?.status || 'unavailable';
    const balNow = acc?.balance ?? G.account?.balance, eqNow = acc?.equity ?? G.account?.equity;
    const floating = lv?.data ? (lv.data.positions || []).reduce((a, p) => a + (+p.profit || 0), 0) : null;
    const inR = G.closed.filter(t => { const d = romeDay(t.closed_utc); return d >= from && d <= to; });
    const realised = inR.reduce((a, t) => a + t.pnl, 0);
    const wins = inR.filter(t => t.pnl > 0).length, losses = inR.filter(t => t.pnl < 0).length;
    const startMs = romeStartMs(from), endMs = romeStartMs(addDays(to, 1));
    const smp = (G.samples || []).map(([ts, b, e]) => ({t: Date.parse(ts), b, e}));
    const before = smp.filter(x => x.t <= startMs).pop();
    let start = null, srcTxt;
    if (before) { start = before.b; srcTxt = `recorded MT5 balance at ${fmtDT(new Date(before.t))}`; }
    else if (balNow != null) { start = balNow - G.closed.filter(t => Date.parse(t.closed_utc) >= startMs).reduce((a, t) => a + t.pnl, 0);
      srcTxt = 'derived: current MT5 balance minus realised P&L since the range start (assumes no deposits/withdrawals in between)'; }
    const incNow = to >= today;
    const g = start ? realised / start : null;
    const gFl = start && incNow && floating != null ? (realised + floating) / start : null;
    // buckets
    const keyOf = ds => bucket === 'week' ? isoWeekKey(ds) : ds;
    const keys = []; for (let d = from; d <= to && keys.length < 400; d = addDays(d, 1)) { const k = keyOf(d); if (keys[keys.length - 1] !== k) keys.push(k); }
    const B = keys.map(k => { const ts = inR.filter(t => keyOf(romeDay(t.closed_utc)) === k); return {k, v: ts.reduce((a, t) => a + t.pnl, 0), n: ts.length}; });
    const mx = Math.max(1e-9, ...B.map(b => Math.abs(b.v)));
    const bars = `<div id="gbars" style="display:flex;gap:4px;align-items:flex-end;height:150px;padding-top:10px;overflow-x:auto">${B.map(b => { const h = Math.abs(b.v) / mx * 95;
      return `<div style="flex:1;min-width:${B.length > 10 ? 30 : 44}px;text-align:center;font-size:10px;color:var(--ink3)"><div class="num ${cls(b.v)}" style="font-size:10px">${b.n ? money(b.v, cc, true) : ''}</div>
      <div style="height:${b.n ? Math.max(3, h) : 2}px;margin:4px auto;width:70%;border-radius:7px;background:${b.v > 0 ? 'linear-gradient(var(--buy),rgba(46,230,166,.2))' : b.v < 0 ? 'linear-gradient(var(--sell),rgba(255,95,126,.2))' : 'rgba(255,255,255,.1)'}"></div>${esc(bucket === 'week' ? b.k.slice(5) : b.k.slice(5))}<br>${b.n}</div>`; }).join('')}</div>`;
    // balance curve: recorded samples in range if we have them, else start + cumulative closed results
    let pts = smp.filter(x => x.t >= startMs && x.t < endMs).map(x => [x.t, x.b]), curveSrc = 'recorded balance samples';
    if (pts.length < 2 && start != null && inR.length) { let c = start; pts = [[startMs, c], ...inR.map(t => [Date.parse(t.closed_utc), c += t.pnl])]; curveSrc = 'derived from closed trades'; }
    let curve = empty('No balance movement in this range', 'The curve fills in from recorded MT5 balance samples (every 5 min) and closed trades.');
    if (pts.length >= 2) {
      const x0 = pts[0][0], x1 = pts[pts.length - 1][0] || x0 + 1, ys = pts.map(p => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const X = t => (x1 === x0 ? 0 : (t - x0) / (x1 - x0)) * 600, Y = v => y1 === y0 ? 60 : 110 - (v - y0) / (y1 - y0) * 100;
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
      curve = `<svg viewBox="0 0 600 120" preserveAspectRatio="none" style="width:100%;height:130px"><defs><linearGradient id="gq" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b7bff" stop-opacity=".45"/><stop offset="1" stop-color="#8b7bff" stop-opacity="0"/></linearGradient></defs>
        <path d="${d}L600,120L0,120Z" fill="url(#gq)"/><path d="${d}" fill="none" stroke="#b9afff" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
        <div class="why">${esc(curveSrc)} · ${money(y0, cc)} – ${money(y1, cc)}</div>`;
    }
    $('#g-sub').innerHTML = `${esc(from === to ? from : from + ' → ' + to)} · Europe/Rome`;
    el.innerHTML = `<div class="grid c4 m2">
      <div class="card tilt enter kpi" id="g-live">${liveCard()}</div>
      <div class="card tilt enter kpi"><div class="lab">Growth (realised)</div><div class="val num ${cls(g)}">${g == null ? '—' : (g >= 0 ? '+' : '') + (g * 100).toFixed(2) + '%'}</div>
        <div class="foot num ${cls(realised)}">${inR.length ? money(realised, cc, true) : money(0, cc)}${gFl != null && floating ? ` · incl. floating ${(gFl >= 0 ? '+' : '') + (gFl * 100).toFixed(2)}%` : ''}</div></div>
      <div class="card tilt enter kpi"><div class="lab">Trades</div><div class="val num">${inR.length}</div><div class="foot">${wins}W / ${losses}L${G.closed_without_eur_result ? ` · ${G.closed_without_eur_result} without € result excluded` : ''}</div></div>
      <div class="card tilt enter kpi"><div class="lab">Win rate</div><div class="val num">${wins + losses ? pct(wins / (wins + losses)) : '—'}</div><div class="foot">${wins + losses ? 'wins / (wins + losses)' : 'no closed trades in range'}</div></div>
      <div class="card tilt enter kpi"><div class="lab">Balance</div><div class="val num sm">${start == null ? '—' : money(start, cc)} → ${incNow ? (balNow == null ? '—' : money(balNow, cc)) : start == null ? '—' : money(start + realised, cc)}</div>
        <div class="foot">${incNow && eqNow != null ? `equity now ${money(eqNow, cc)} · ` : ''}${esc(start == null ? 'no MT5 balance available' : 'start ' + srcTxt)}</div></div>
      <div class="card tilt enter span2"><h3>P&amp;L per ${bucket} ${chip('historical')}</h3>${inR.length ? bars : empty('No closed trades in this range', 'Bars appear when HM closes trades; results come from MT5 net profit.')}</div>
      <div class="card tilt enter span2"><h3>Balance</h3>${curve}</div></div>`;
    const gb = $('#gbars'); if (gb) gb.scrollLeft = gb.scrollWidth;
  }
  function liveCard() {
    const cc = (G && G.currency) || S.cur, lv = S.live, lst = lv?.status || 'unavailable';
    const fl = lv?.data ? (lv.data.positions || []).reduce((a, p) => a + (+p.profit || 0), 0) : null, rt = realisedToday();
    return `<div class="lab">Live P&amp;L today</div><div class="val num ${cls(fl == null ? null : rt + fl)}">${fl == null ? '—' : money(rt + fl, cc, true)}</div>
      <div class="foot">${chip(lst)} realised ${money(rt, cc, true)} · floating ${fl == null ? '—' : money(fl, cc, true)}</div>`;
  }
  function realisedToday() { return (G?.closed || []).filter(t => romeDay(t.closed_utc) === today).reduce((a, t) => a + t.pnl, 0); }
  G = await api('/api/growth'); draw();
  let lastDraw = Date.now();
  return {onLive: () => { const e = $('#g-live'); if (e) e.innerHTML = liveCard(); if (Date.now() - lastDraw > 60000) { lastDraw = Date.now(); draw(); } }, destroy() {}};
}

// ================================================================== HEALTH
async function Health(pg) {
  const [h, inc] = await Promise.all([api('/api/health'), api('/api/incidents?page_size=40')]);
  pg.innerHTML = `<div class="page-title enter"><h1>Integration health</h1><span class="sub">checked ${esc(fmtT(h.as_of))} Rome</span></div>
  <div class="grid c2"><div class="card tilt enter"><h3>Integrations</h3><div class="list">${h.checks.map(c => `<div class="row"><div class="grow"><div class="t1">${esc(c.name)}</div>
    <div class="t2">${esc(typeof c.detail === 'string' ? c.detail : c.detail ? Object.entries(c.detail).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(' · ') : '')}</div></div>
    <div style="text-align:right">${chip(c.status)}<div class="muted" style="font-size:11px;margin-top:3px">${c.as_of ? esc(ago(c.as_of)) : ''}</div></div></div>`).join('')}</div></div>
  <div class="card tilt enter"><h3>Incidents ${inc.total != null ? `<span class="muted" style="text-transform:none;letter-spacing:0">${inc.total} total</span>` : ''}</h3>${inc.status === 'unavailable' ? empty('Incidents unavailable', inc.reason) : inc.items.length ? `<div class="list">${inc.items.map(i => `<div class="row"><div class="grow"><div class="t1"><span class="${i.severity === 'critical' ? 'neg' : i.severity === 'warn' ? '' : 'muted'}">${esc(i.severity)}</span> · ${esc(i.kind)}</div><div class="t2">${esc(typeof i.detail === 'string' ? i.detail : JSON.stringify(i.detail))}</div></div><div class="muted" style="font-size:11px;text-align:right">${esc(fmtDT(i.ts_utc))}</div></div>`).join('')}</div>` : empty('No incidents recorded')}</div>
  <div class="card tilt enter span2"><h3>Session</h3><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="muted" style="font-size:13px">Ceylix Auto Trading v${esc(S.session?.version || '')} · read-only · live data via ${D.MODE === 'supabase' ? 'Supabase Realtime' : 'server-sent events'} (no AI tokens)</span><button class="btn" id="lo" style="margin-left:auto">Log out</button></div></div></div>`;
  $('#lo').onclick = async () => { await D.logout(); showLogin(); };
  const iv = setInterval(async () => { if (location.hash.startsWith('#/health')) route(); }, 30000);
  return {destroy() { clearInterval(iv); }};
}

// ------------------------------------------------------------------ boot
async function boot() {
  const s = S.session = await D.session().catch(() => null);
  if (!s) { document.body.innerHTML = `<div class="login"><div class="card">${empty('Cannot reach the Ceylix server', 'You may be offline. No data is shown.')}<button class="btn pri" id="retry">Retry</button></div></div>`; $('#retry').onclick = () => location.reload(); return; }
  if (!s.authenticated) return showLogin(s.auth_configured ? '' : 'Server passphrase not set yet. Run scripts/set_passphrase.py on the server.');
  shell(); renderBanner(); startStream(); route();
}
addEventListener('online', renderBanner); addEventListener('offline', renderBanner);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', {scope: './'}).catch(() => {});
boot();
