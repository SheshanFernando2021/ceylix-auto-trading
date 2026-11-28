// Shared UI helpers. All times shown in Europe/Rome with a "Rome" label.
export const TZ = 'Europe/Rome';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const dtf = new Intl.DateTimeFormat('en-GB', {timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false});
const tf = new Intl.DateTimeFormat('en-GB', {timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false});
const df = new Intl.DateTimeFormat('en-GB', {timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short'});
export const toDate = v => v == null ? null : (typeof v === 'number' ? new Date(v * 1000) : new Date(String(v).replace(' ', 'T')));
export const fmtDT = v => { const d = toDate(v); return d && !isNaN(d) ? dtf.format(d) + ' Rome' : '—'; };
export const fmtT = v => { const d = toDate(v); return d && !isNaN(d) ? tf.format(d) : '—'; };
export const fmtD = v => { const d = toDate(v); return d && !isNaN(d) ? df.format(d) : '—'; };
export const ago = v => {
  const d = toDate(v); if (!d || isNaN(d)) return '—';
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 60) return `${Math.round(s)}s ago`; if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${(s / 3600).toFixed(1)}h ago`; return `${Math.round(s / 86400)}d ago`;
};
export const dur = s => {
  if (s == null) return '—'; s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${ss}s` : `${ss}s`;
};
export const num = (v, d = 2) => v == null || isNaN(v) ? '—' : Number(v).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const CUR = {EUR: '€', USD: '$', GBP: '£'};
export const money = (v, cur = 'EUR', sign = false) => {
  if (v == null || isNaN(v)) return '—';
  const s = sign && v > 0 ? '+' : v < 0 ? '−' : '';
  return `${s}${CUR[cur] || (cur ? cur + ' ' : '')}${num(Math.abs(v), 2)}`;
};
export const pct = (v, d = 0) => v == null || isNaN(v) ? '—' : `${(v * 100).toFixed(d)}%`;
export const cls = v => v == null ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '';

const STATUS_TXT = {live: 'Live', delayed: 'Delayed', historical: 'Historical', unavailable: 'Unavailable'};
export function chip(status, extra = '') {
  const s = STATUS_TXT[status] ? status : 'unavailable';
  return `<span class="chip ${s}" title="${esc(extra)}"><span class="d"></span>${STATUS_TXT[s]}${extra ? ' · ' + esc(extra) : ''}</span>`;
}
export const empty = (txt, why = '') => `<div class="empty"><span class="ico">◌</span>${esc(txt)}${why ? `<div class="why">${esc(why)}</div>` : ''}</div>`;

// Animated number tween (spring-ish easing)
export function tween(el, to, fmt, ms = 700) {
  if (!el) return;
  const from = parseFloat(el.dataset.v ?? to);
  el.dataset.v = to;
  if (to == null || isNaN(to) || from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = t => {
    const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 4);
    el.textContent = fmt(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// 3D tilt + specular highlight with spring damping. Desktop: pointer. Phone: subtle device tilt.
const tilted = new WeakSet();
export function tilt(root = document) {
  $$('.card.tilt', root).forEach(card => {
    if (tilted.has(card)) return; tilted.add(card);
    let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
    const loop = () => {
      cx += (tx - cx) * .12; cy += (ty - cy) * .12;
      card.style.transform = `perspective(1000px) rotateX(${cy}deg) rotateY(${cx}deg) translateZ(0)`;
      if (Math.abs(tx - cx) > .01 || Math.abs(ty - cy) > .01) raf = requestAnimationFrame(loop); else raf = 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
    card.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      card.style.setProperty('--mx', `${x * 100}%`); card.style.setProperty('--my', `${y * 100}%`);
      tx = (x - .5) * 6; ty = -(y - .5) * 6; kick();
    });
    card.addEventListener('pointerleave', () => { tx = 0; ty = 0; kick(); });
  });
}
let parallaxOn = false;
export function parallax() {
  if (parallaxOn || matchMedia('(prefers-reduced-motion: reduce)').matches) return; parallaxOn = true;
  const root = document.documentElement;
  addEventListener('pointermove', e => { root.style.setProperty('--px', (e.clientX / innerWidth - .5).toFixed(3)); root.style.setProperty('--py', (e.clientY / innerHeight - .5).toFixed(3)); }, {passive: true});
  addEventListener('deviceorientation', e => {
    if (e.gamma == null) return;
    root.style.setProperty('--px', Math.max(-.5, Math.min(.5, e.gamma / 60)).toFixed(3));
    root.style.setProperty('--py', Math.max(-.5, Math.min(.5, (e.beta - 45) / 60)).toFixed(3));
  }, {passive: true});
}

export const BOT_COLORS = {
  'HM': '#a99bff', 'Market Observer': '#45d4ff', 'Strategy Analyst': '#34e39a', 'News Intelligence': '#ffc145',
  'Algorithm Researcher': '#ff7ac6', 'System Auditor': '#ff8f5a'
};
const INIT = {'HM': 'HM', 'Market Observer': 'MO', 'Strategy Analyst': 'SA', 'News Intelligence': 'NI', 'Algorithm Researcher': 'AR', 'System Auditor': 'AU'};
export const initials = n => INIT[n] || (n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
export const avatar = n => `<span class="av" style="background:${BOT_COLORS[n] || '#9aa6c0'}">${esc(initials(n))}</span>`;

// minimal, safe markdown (headings, bold, lists, code) -> HTML
export function md(txt) {
  const lines = esc(txt || '').split('\n');
  let out = '', inList = false;
  for (const l of lines) {
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { if (inList) { out += '</ul>'; inList = false; } out += `<h4 style="margin:12px 0 6px;font-size:${18 - m[1].length * 1.5}px">${m[2]}</h4>`; continue; }
    if ((m = l.match(/^\s*[-*]\s+(.*)/))) { if (!inList) { out += '<ul style="margin:4px 0;padding-left:18px">'; inList = true; } out += `<li>${m[1]}</li>`; continue; }
    if (inList) { out += '</ul>'; inList = false; }
    out += l.trim() ? `<p style="margin:4px 0">${l}</p>` : '';
  }
  if (inList) out += '</ul>';
  return out.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
}
