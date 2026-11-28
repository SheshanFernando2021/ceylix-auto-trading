// Bots network visualisation. Pulses are ONLY emitted for real logged bots_activity events (pulse() is called by the app
// when the API/SSE delivers a new row). With no events the graph sits idle (nodes breathe gently, no traffic drawn).
import {BOT_COLORS, initials} from './ui.js';
export const BOT_ORDER = ['HM', 'Market Observer', 'Strategy Analyst', 'News Intelligence', 'Algorithm Researcher', 'System Auditor'];
const BASE_LINKS = [['HM', 'Market Observer'], ['HM', 'Strategy Analyst'], ['HM', 'News Intelligence'], ['HM', 'Algorithm Researcher'],
  ['HM', 'System Auditor'], ['Market Observer', 'Strategy Analyst'], ['Strategy Analyst', 'News Intelligence'],
  ['Algorithm Researcher', 'System Auditor'], ['Market Observer', 'Algorithm Researcher']];

export function makeNetwork(canvas) {
  const ctx = canvas.getContext('2d');
  const nodes = {}; let W = 0, H = 0, raf = 0, running = true;
  const pulses = [], glows = {}, links = BASE_LINKS.map(x => ({a: x[0], b: x[1], n: 0}));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function layout() {
    const r = canvas.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    W = r.width; H = r.height; canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = W / 2, cy = H / 2 - 6, R = Math.min(W * .38, H * .36);
    nodes['HM'] = {x: cx, y: cy, r: 26, ph: 0};
    BOT_ORDER.slice(1).forEach((n, i) => {
      const a = -Math.PI / 2 + i * 2 * Math.PI / 5;
      nodes[n] = {x: cx + Math.cos(a) * R * 1.12, y: cy + Math.sin(a) * R, r: 19, ph: i * 1.3};
    });
  }
  const pos = (n, t) => { const p = nodes[n]; if (!p) return null; const k = reduce ? 0 : 1;
    return {x: p.x + Math.sin(t / 1900 + p.ph) * 2.2 * k, y: p.y + Math.cos(t / 2300 + p.ph) * 2.2 * k, r: p.r}; };
  function frame(t) {
    ctx.clearRect(0, 0, W, H);
    for (const l of links) {
      const a = pos(l.a, t), b = pos(l.b, t); if (!a || !b) continue;
      const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      g.addColorStop(0, hexA(BOT_COLORS[l.a], .28 + Math.min(.3, l.n * .02))); g.addColorStop(1, hexA(BOT_COLORS[l.b], .28 + Math.min(.3, l.n * .02)));
      ctx.strokeStyle = g; ctx.lineWidth = 1 + Math.min(2, l.n * .1); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i], k = (t - p.t0) / p.d;
      if (k >= 1) { glows[p.to] = t; pulses.splice(i, 1); continue; }
      if (k < 0) continue;
      const a = pos(p.from, t), b = pos(p.to, t); if (!a || !b) { pulses.splice(i, 1); continue; }
      const e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const x = a.x + (b.x - a.x) * e, y = a.y + (b.y - a.y) * e, c = BOT_COLORS[p.from] || '#fff';
      for (let j = 6; j >= 1; j--) { // comet tail
        const ee = Math.max(0, e - j * .025); ctx.fillStyle = hexA(c, .09 * (7 - j));
        ctx.beginPath(); ctx.arc(a.x + (b.x - a.x) * ee, a.y + (b.y - a.y) * ee, 3 + (6 - j) * .3, 0, 7); ctx.fill();
      }
      const rg = ctx.createRadialGradient(x, y, 0, x, y, 14); rg.addColorStop(0, '#fff'); rg.addColorStop(.25, c); rg.addColorStop(1, hexA(c, 0));
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, 14, 0, 7); ctx.fill();
    }
    for (const n of BOT_ORDER) {
      const p = pos(n, t); if (!p) continue; const c = BOT_COLORS[n];
      const gl = glows[n] ? Math.max(0, 1 - (t - glows[n]) / 1600) : 0;
      if (gl > 0) { ctx.strokeStyle = hexA(c, gl * .8); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 4 + (1 - gl) * 18, 0, 7); ctx.stroke(); }
      const halo = ctx.createRadialGradient(p.x, p.y, p.r * .4, p.x, p.y, p.r * 2.4);
      halo.addColorStop(0, hexA(c, .35 + gl * .4)); halo.addColorStop(1, hexA(c, 0));
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 2.4, 0, 7); ctx.fill();
      const body = ctx.createLinearGradient(p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r);
      body.addColorStop(0, 'rgba(255,255,255,.28)'); body.addColorStop(1, 'rgba(255,255,255,.04)');
      ctx.fillStyle = 'rgba(10,14,26,.85)'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
      ctx.fillStyle = body; ctx.fill();
      ctx.strokeStyle = hexA(c, .9); ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = c; ctx.font = `700 ${n === 'HM' ? 14 : 11.5}px Inter,-apple-system,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(initials(n), p.x, p.y + .5);
      ctx.fillStyle = 'rgba(220,228,245,.85)'; ctx.font = '600 10.5px Inter,-apple-system,sans-serif';
      ctx.fillText(n === 'HM' ? 'HM · Execution' : n, p.x, p.y + p.r + 13);
    }
    raf = running ? requestAnimationFrame(frame) : 0;
  }
  layout(); new ResizeObserver(layout).observe(canvas);
  raf = requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running && !raf) raf = requestAnimationFrame(frame); });
  return {
    pulse(from, to, delay = 0) {
      if (!nodes[from]) return;
      if (!to || !nodes[to] || to === from) { glows[from] = performance.now() + delay; return; }
      let l = links.find(x => (x.a === from && x.b === to) || (x.a === to && x.b === from));
      if (!l) { l = {a: from, b: to, n: 0}; links.push(l); }
      l.n++; pulses.push({from, to, t0: performance.now() + delay, d: 1400});
    },
    setLinkCounts(arr) { for (const x of arr || []) { let l = links.find(y => (y.a === x.a && y.b === x.b) || (y.a === x.b && y.b === x.a));
      if (!l) links.push(l = {a: x.a, b: x.b, n: 0}); l.n = x.count; } },
    stop() { running = false; cancelAnimationFrame(raf); raf = 0; }
  };
}
function hexA(hex, a) { hex = hex || '#ffffff'; const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
