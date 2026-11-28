// Data layer with two backends:
//  - local:    the aiohttp backend on the same origin (/api/*, SSE /api/stream)
//  - supabase: the public build; reads the Supabase mirror written by the box pusher (tables live_tick, live, snapshots,
//              bot_activity; RLS = signed-in viewer only). Live via Realtime. Status badges are recomputed in the browser
//              from the data's own timestamps, so nothing is ever shown as live when it is not.
import CFG from './config.js';
export const MODE = CFG.mode || 'local';
const TH = {live: 5, delayed: 120, tick: 10};
let sb = null;
export const sbClient = () => sb || (sb = window.supabase.createClient(CFG.url, CFG.key, {auth: {persistSession: true, autoRefreshToken: true, storageKey: 'ceylix-auth'}}));

export class AuthError extends Error {}

// ------------------------------------------------------------------ auth
export async function session() {
  if (MODE === 'local') return fetch('/api/session', {credentials: 'same-origin', cache: 'no-store'}).then(r => r.json());
  const {data} = await sbClient().auth.getSession();
  return {authenticated: !!data.session, auth_configured: true, app: 'Ceylix Auto Trading', version: CFG.version || '', banner: CFG.banner || null, email: CFG.email};
}
export async function login(passphrase) {
  if (MODE === 'local') {
    const r = await fetch('/api/login', {method: 'POST', headers: {'Content-Type': 'application/json'}, credentials: 'same-origin', body: JSON.stringify({passphrase})});
    if (r.ok) return {ok: true};
    const j = await r.json().catch(() => ({}));
    return {ok: false, error: j.error || 'invalid_passphrase'};
  }
  const {error} = await sbClient().auth.signInWithPassword({email: CFG.email, password: passphrase});
  if (!error) return {ok: true};
  return {ok: false, error: /rate|too many/i.test(error.message) ? 'too_many_attempts' : 'invalid_passphrase'};
}
export async function logout() {
  if (MODE === 'local') return fetch('/api/logout', {method: 'POST', credentials: 'same-origin'});
  await sbClient().auth.signOut();
}

// ------------------------------------------------------------------ live object (same shape as /api/live)
const ageOf = ts => ts ? Math.round((Date.now() - new Date(ts).getTime()) / 100) / 10 : null;
export function buildLive(d) {
  if (!d) return {status: 'unavailable', as_of: null, age_s: null, error: 'no live data mirrored yet', service: {connected: false, reason: 'no live data mirrored yet'}, data: null};
  const a = ageOf(d.ts_utc);
  const status = a == null ? 'unavailable' : a <= TH.live ? 'live' : a <= TH.delayed ? 'delayed' : 'historical';
  const ok = status === 'live' || status === 'delayed';
  const tk = d.tick || {}, risk = d.risk || {};
  // tick age = age reported by the monitor when written + time since written
  const tkAge = tk.age_s == null || a == null ? null : Math.round((tk.age_s + Math.max(0, a)) * 10) / 10;
  const tkStatus = status !== 'live' ? status : tkAge == null ? 'unavailable' : tkAge <= TH.tick ? 'live' : 'delayed';
  return {status, as_of: d.ts_utc, age_s: a, error: null, service: {connected: ok, reason: ok ? null : `no update for ${a}s`},
    data: {...d, tick: d.tick ? {...d.tick, age_s: tkAge, time_utc: d.tick.time_utc || d.ts_utc} : d.tick},
    fields: {tick: {status: tkStatus, as_of: tk.time_utc || d.ts_utc, age_s: tkAge},
      account: {status: d.account ? status : 'unavailable', as_of: d.ts_utc},
      risk: {status: risk.verified ? status : 'unavailable', as_of: d.ts_utc, reason: risk.verified ? null : risk.reason},
      positions: {status, as_of: d.ts_utc}, terminal: {status: d.terminal ? status : 'unavailable', as_of: d.ts_utc}}};
}

// ------------------------------------------------------------------ stream
// handlers: live(liveObj, changed), heartbeat(liveObj), activity(items), alive()
export function stream(h) {
  if (MODE === 'local') {
    const es = new EventSource('/api/stream?since=' + encodeURIComponent(new Date().toISOString().slice(0, 19) + 'Z'));
    es.addEventListener('live', e => { h.alive(); h.live(JSON.parse(e.data), true); });
    es.addEventListener('heartbeat', e => { h.alive(); h.heartbeat(JSON.parse(e.data)); });
    es.addEventListener('activity', e => h.activity(JSON.parse(e.data)));
    es.onerror = () => h.error && h.error();
    return {close: () => es.close(), staleAfterMs: 12000};
  }
  const c = sbClient();
  let full = null, tick = null;
  const merged = () => (full || tick) ? {...(full || {}), ...(tick || {})} : null;
  const emit = changed => h.live(buildLive(merged()), changed);
  // keep whichever source (Cloudflare relay or Supabase) carries the newer monitor timestamp
  const setTick = p => { if (p && (!tick || !p.ts_utc || !tick.ts_utc || p.ts_utc >= tick.ts_utc)) { tick = p; return true; } return false; };
  const rl = relay(c, p => { h.alive(); if (setTick(p)) emit(true); });
  const poll = async () => {  // initial load + liveness check / fallback if Realtime drops (1 tiny row)
    const [t, f] = await Promise.all([c.from('live_tick').select('payload').eq('id', 1).maybeSingle(),
      full ? Promise.resolve({data: {payload: full}}) : c.from('live').select('payload').eq('id', 1).maybeSingle()]);
    if (t.error) { if (t.error.code === 'PGRST301' || /JWT/.test(t.error.message)) h.unauth && h.unauth(); h.error && h.error(); return; }
    h.alive();
    if (f.data) full = f.data.payload;
    const nt = t.data?.payload || null;
    const changed = JSON.stringify(nt) !== JSON.stringify(tick);
    setTick(nt); emit(changed);
  };
  poll();
  const ch = c.channel('ceylix-live')
    .on('postgres_changes', {event: '*', schema: 'public', table: 'live_tick'}, p => { h.alive(); if (setTick(p.new.payload)) emit(true); })
    .on('postgres_changes', {event: '*', schema: 'public', table: 'live'}, p => { h.alive(); full = p.new.payload; emit(true); })
    .on('postgres_changes', {event: 'INSERT', schema: 'public', table: 'bot_activity'}, p => h.activity([p.new.payload]))
    .subscribe(st => { if (st === 'SUBSCRIBED') h.alive(); });
  const ivPoll = setInterval(poll, 15000);
  const ivHb = setInterval(() => { const m = merged(); if (m) h.heartbeat(buildLive(m)); }, 3000);
  return {close() { rl.close(); clearInterval(ivPoll); clearInterval(ivHb); c.removeChannel(ch); }, staleAfterMs: 35000};
}

// Cloudflare live relay (Worker + Durable Object WebSocket). Primary real-time source (~1 s); Supabase stays as fallback.
// Auth: the signed-in Supabase access token goes in the WebSocket subprotocol and is verified by the Worker.
export const RELAY = {state: 'off', last: 0, frames: 0};
function relay(c, onFrame) {
  if (!CFG.relay || typeof WebSocket === 'undefined') return {close() {}};
  let ws = null, closed = false, backoff = 2000, ka = null, tmo = null;
  const open = async () => {
    if (closed) return;
    const {data} = await c.auth.getSession();
    const tok = data.session?.access_token;
    if (!tok) { tmo = setTimeout(open, 5000); return; }
    RELAY.state = 'connecting';
    try { ws = new WebSocket(CFG.relay, ['ceylix.v1', tok]); } catch (e) { tmo = setTimeout(open, backoff); return; }
    ws.onopen = () => { RELAY.state = 'open'; backoff = 2000; ka = setInterval(() => { try { ws.send('ping'); } catch (e) {} }, 25000); };
    ws.onmessage = e => {
      if (e.data === 'pong') return;
      let f; try { f = JSON.parse(e.data); } catch (x) { return; }
      if (f.t !== 'live') return;
      RELAY.last = Date.now(); RELAY.frames++;
      delete f.t; delete f.sent_utc; onFrame(f);
    };
    ws.onclose = () => { RELAY.state = 'closed'; clearInterval(ka); if (!closed) { tmo = setTimeout(open, backoff); backoff = Math.min(30000, backoff * 2); } };
    ws.onerror = () => {};
  };
  open();
  // phones suspend sockets in the background: reconnect immediately when the app comes back to the foreground
  const vis = () => { if (document.visibilityState === 'visible' && (!ws || ws.readyState > 1)) { clearTimeout(tmo); backoff = 2000; open(); } };
  document.addEventListener('visibilitychange', vis);
  return {close() { closed = true; clearTimeout(tmo); clearInterval(ka); document.removeEventListener('visibilitychange', vis); try { ws && ws.close(); } catch (e) {} }};
}

// ------------------------------------------------------------------ REST-like reads
let LIVE = null;           // last live object (set by app) for status patching
export const setLive = l => { LIVE = l; };
const liveStatus = () => LIVE ? LIVE.status : 'unavailable';
const snapCache = new Map();
async function snap(key) {
  const {data, error} = await sbClient().from('snapshots').select('payload, as_of').eq('key', key).maybeSingle();
  if (error) { if (/JWT|permission/i.test(error.message)) throw new AuthError('unauthorized'); throw new Error(error.message); }
  if (!data) return null;
  return {...data.payload, _snapshot_as_of: data.as_of};
}
const ALIAS = {'strategy analysist': 'Strategy Analyst', 'algorithm researcher': 'Algorithm Researcher', 'market observer': 'Market Observer',
  'news intelligence': 'News Intelligence', 'system auditor': 'System Auditor', 'hm': 'HM', 'strategy analyst': 'Strategy Analyst'};
const romeDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Rome'}).format(d);
function isoWeek(dateStr) {
  const d = new Date(dateStr + 'T12:00:00Z'); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day + 3);
  const y = d.getUTCFullYear(), j4 = new Date(Date.UTC(y, 0, 4));
  const w = 1 + Math.round(((d - j4) / 864e5 - 3 + ((j4.getUTCDay() + 6) % 7)) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
const unav = (reason, extra = {}) => ({status: 'unavailable', reason, ...extra});

export async function api(path) {
  if (MODE === 'local') {
    const r = await fetch(path, {credentials: 'same-origin', cache: 'no-store'});
    if (r.status === 401) throw new AuthError('unauthorized');
    if (r.status === 503) { const j = await r.json().catch(() => ({})); if (j.error === 'auth_not_configured') throw new AuthError('auth_not_configured'); }
    if (!r.ok && r.status !== 404) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
  const u = new URL(path, location.origin), p = u.pathname.replace(/^\/api\//, ''), q = u.searchParams;
  const seg = p.split('/').map(decodeURIComponent);
  const ls = liveStatus();
  switch (seg[0]) {
    case 'live': return LIVE || buildLive(null);
    case 'summary': {
      const s = await snap('summary'); if (!s) return unav('summary not mirrored yet', {db: unav('not mirrored yet')});
      const d = LIVE?.data; s.status = ls; s.as_of = LIVE?.as_of; s.service = LIVE?.service || s.service;
      if (s.daily) s.daily_status = ls;
      if (d) { s.positions = d.positions || []; s.tick = d.tick; s.entry_blocks = d.entry_blocks || []; }
      return s;
    }
    case 'positions': {
      const s = await snap('positions') || {items: []}; const d = LIVE?.data;
      const live = d?.positions || [];
      const items = live.map(lp => ({...(s.items || []).find(x => x.ticket === lp.ticket) || {}, ...lp}));
      return {status: ls, as_of: LIVE?.as_of, service: LIVE?.service, items: d ? items : [], db: s.db};
    }
    case 'orders': { const s = await snap('orders') || {}; return {...s, status: ls, as_of: LIVE?.as_of, service: LIVE?.service, live_orders: LIVE?.data?.orders || []}; }
    case 'candles': {
      const tf = q.get('tf') || 'M1'; const s = await snap('candles:' + tf);
      if (!s) return unav('candles not mirrored yet', {items: []});
      const items = s.items || [], tfS = {M1: 60, M5: 300, M15: 900}[tf] || 60;
      const lastAge = items.length ? Date.now() / 1000 - items[items.length - 1].t - tfS : null;
      s.status = items.length ? (ls === 'live' && lastAge < 180 ? 'live' : 'historical') : 'unavailable';
      return s;
    }
    case 'trades': {
      const all = await snap('trades');
      if (!all) return unav('trade history not mirrored yet');
      if (all.status === 'unavailable') return all;
      if (seg[1]) {
        const id = seg[1]; const t = (all.items || []).find(x => String(x.id) === id || x.plan_id === id);
        if (!t) return {status: 'not_found'};
        const d = await snap('trade:' + t.id); return d || {status: 'not_found'};
      }
      let rows = all.items || [];
      const qq = (q.get('q') || '').toLowerCase(), side = q.get('side'), outcome = q.get('outcome');
      if (qq) rows = rows.filter(t => JSON.stringify([t.ticket, t.plan_id, t.thesis, t.close_reason, t.side]).toLowerCase().includes(qq));
      if (side) rows = rows.filter(t => (t.side || '').toUpperCase() === side.toUpperCase());
      if (outcome) rows = rows.filter(t => t.outcome === outcome || t.state === outcome);
      const page = +(q.get('page') || 1), ps = +(q.get('page_size') || 20);
      return {...all, total: rows.length, page, page_size: ps, items: rows.slice((page - 1) * ps, page * ps)};
    }
    case 'bots': {
      if (!seg[1]) return (await snap('bots')) || unav('bots not mirrored yet', {items: [], links: []});
      const name = ALIAS[seg[1].toLowerCase()] || seg[1];
      const s = await snap('bot:' + name); if (!s) return {status: 'not_found'};
      const page = +(q.get('page') || 1), ps = +(q.get('page_size') || 50), hist = s.history || [];
      return {...s, page, page_size: ps, history: hist.slice((page - 1) * ps, page * ps)};
    }
    case 'activity': {
      const since = q.get('since') || new Date(Date.now() - 864e5).toISOString();
      const {data, error} = await sbClient().from('bot_activity').select('payload').gt('ts_utc', since).order('ts_utc', {ascending: false}).limit(50);
      if (error) throw new Error(error.message);
      if (!data.length) { const b = await snap('bots'); if (b && b.status === 'unavailable') return unav(b.reason, {items: []}); }
      return {status: 'live', items: data.map(r => r.payload)};
    }
    case 'audit': {
      const kind = seg[1];
      const key = kind === 'daily' ? (q.get('date') || romeDate()) : (q.get('week') || isoWeek(romeDate()));
      const s = await snap(`audit:${kind}:${key}`);
      return s || unav(`no ${kind} audit mirrored for ${key} (the mirror keeps the last 14 days / 8 weeks)`, {period: {key}});
    }
    case 'incidents': {
      const s = await snap('incidents'); if (!s) return unav('incidents not mirrored yet', {items: []});
      const page = +(q.get('page') || 1), ps = +(q.get('page_size') || 50), items = s.items || [];
      return {...s, page, items: items.slice((page - 1) * ps, page * ps)};
    }
    case 'growth': return (await snap('growth')) || unav('growth data not mirrored yet');
    case 'health': {
      const [s, pu] = await Promise.all([snap('health'), snap('pusher')]);
      const checks = (s?.checks || []).filter(c => c.name !== 'PWA backend');
      const d = LIVE?.data, lst = ls;
      const set = (name, status, as_of, detail) => { const c = checks.find(x => x.name === name); const v = {name, status, as_of, age_s: ageOf(as_of), detail};
        if (c) Object.assign(c, v); else checks.unshift(v); };
      set('Service live.json', lst, LIVE?.as_of, RELAY.state === 'open' ? `Cloudflare relay (real time, ${RELAY.frames} frames)` : 'mirrored via Supabase (live_tick every ~2 s)');
      if (d) {
        set('MT5 tick feed', LIVE.fields.tick.status, LIVE.fields.tick.as_of, {tick_age_s: LIVE.fields.tick.age_s, spread: d.tick?.spread});
        set('MT5 terminal', d.terminal?.connected ? lst : 'unavailable', LIVE.as_of, d.terminal || 'no terminal info');
        set('Monitor loop', d.monitor ? lst : 'unavailable', LIVE.as_of, d.monitor || null);
      }
      for (const c of checks) if (c.age_s == null && c.as_of) c.age_s = ageOf(c.as_of);
      const pa = ageOf(pu?.ts_utc);
      checks.push({name: 'Supabase pusher (box)', status: pa == null ? 'unavailable' : pa <= 90 ? 'live' : pa <= 300 ? 'delayed' : 'historical', as_of: pu?.ts_utc || null, age_s: pa,
        detail: pu ? {version: pu.version, requests: pu.requests, errors: pu.errors, snapshot_every_s: pu.intervals_s?.snapshots} : 'no heartbeat mirrored'});
      checks.push({name: 'Health snapshot', status: s ? (ageOf(s._snapshot_as_of) <= 90 ? 'live' : 'delayed') : 'unavailable', as_of: s?._snapshot_as_of || null, age_s: ageOf(s?._snapshot_as_of), detail: 'other checks are as of this snapshot'});
      return {status: lst, as_of: new Date().toISOString(), service: LIVE?.service, checks};
    }
  }
  throw new Error('unknown endpoint ' + path);
}
