// Candlestick chart (lightweight-charts v4) + volume-profile overlay on the price axis + replay controls.
import {TZ} from './ui.js';
const LWC = window.LightweightCharts;
const tfmt = new Intl.DateTimeFormat('en-GB', {timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false});
const dfmt = new Intl.DateTimeFormat('en-GB', {timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false});

export function makeChart(el, {height} = {}) {
  el.innerHTML = '';
  const chart = LWC.createChart(el, {
    autoSize: true, height: height || el.clientHeight,
    layout: {background: {type: 'solid', color: 'transparent'}, textColor: '#9aa6c0', fontSize: 11,
             fontFamily: '-apple-system,BlinkMacSystemFont,Inter,Segoe UI,Roboto,sans-serif'},
    grid: {vertLines: {color: 'rgba(255,255,255,.04)'}, horzLines: {color: 'rgba(255,255,255,.04)'}},
    rightPriceScale: {borderColor: 'rgba(255,255,255,.08)', scaleMargins: {top: .08, bottom: .22}},
    timeScale: {borderColor: 'rgba(255,255,255,.08)', timeVisible: true, secondsVisible: false, rightOffset: 4,
                tickMarkFormatter: t => tfmt.format(new Date(t * 1000))},
    localization: {timeFormatter: t => dfmt.format(new Date(t * 1000)) + ' Rome', priceFormatter: p => p.toFixed(1)},
    crosshair: {mode: 0, vertLine: {color: 'rgba(169,155,255,.4)', labelBackgroundColor: '#3a3370'},
                horzLine: {color: 'rgba(169,155,255,.4)', labelBackgroundColor: '#3a3370'}},
    handleScale: {axisPressedMouseMove: true}, kineticScroll: {touch: true, mouse: false},
  });
  const candles = chart.addCandlestickSeries({upColor: '#2ee6a6', downColor: '#ff5f7e', borderVisible: false,
    wickUpColor: 'rgba(46,230,166,.8)', wickDownColor: 'rgba(255,95,126,.8)', priceLineColor: 'rgba(169,155,255,.7)'});
  const vol = chart.addHistogramSeries({priceScaleId: 'vol', priceFormat: {type: 'volume'}, lastValueVisible: false, priceLineVisible: false});
  chart.priceScale('vol').applyOptions({scaleMargins: {top: .82, bottom: 0}});
  // volume profile canvas overlay
  const cv = document.createElement('canvas'); cv.className = 'vp'; el.appendChild(cv);
  const state = {bars: [], visibleUpTo: Infinity, extra: {}};
  let dead = false;
  const drawVP = () => {
    if (dead) return;
    const w = el.clientWidth, h = el.clientHeight, dpr = devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const lr = chart.timeScale().getVisibleLogicalRange();
    let bars = state.bars.filter(b => b.time <= state.visibleUpTo);
    if (lr) bars = bars.slice(Math.max(0, Math.floor(lr.from)), Math.ceil(lr.to) + 1);
    if (bars.length < 2) return;
    const lo = Math.min(...bars.map(b => b.low)), hi = Math.max(...bars.map(b => b.high));
    if (!(hi > lo)) return;
    const N = 40, step = (hi - lo) / N, bins = new Array(N).fill(0);
    for (const b of bars) {  // spread each bar's volume uniformly over its range
      const v = b.volume || 0; if (!v) continue;
      const a = Math.max(0, Math.floor((b.low - lo) / step)), z = Math.min(N - 1, Math.floor((b.high - lo) / step));
      for (let i = a; i <= z; i++) bins[i] += v / (z - a + 1);
    }
    const mx = Math.max(...bins); if (!mx) return;
    const axisW = chart.priceScale('right').width(), right = w - axisW, maxW = Math.min(110, (w - axisW) * .28);
    const poc = bins.indexOf(mx);
    for (let i = 0; i < N; i++) {
      const y1 = candles.priceToCoordinate(lo + i * step), y2 = candles.priceToCoordinate(lo + (i + 1) * step);
      if (y1 == null || y2 == null) continue;
      const bw = bins[i] / mx * maxW;
      const g = ctx.createLinearGradient(right - bw, 0, right, 0);
      g.addColorStop(0, i === poc ? 'rgba(255,193,69,.12)' : 'rgba(126,166,255,.08)');
      g.addColorStop(1, i === poc ? 'rgba(255,193,69,.75)' : 'rgba(126,166,255,.5)');
      ctx.fillStyle = g; ctx.fillRect(right - bw, Math.min(y1, y2) + .5, bw, Math.max(1, Math.abs(y2 - y1) - 1));
    }
    const yp = candles.priceToCoordinate(lo + (poc + .5) * step);
    if (yp != null) { ctx.fillStyle = 'rgba(255,193,69,.9)'; ctx.font = '600 10px Inter,sans-serif'; ctx.fillText('POC', right - maxW - 26, yp + 3); }
  };
  chart.timeScale().subscribeVisibleLogicalRangeChange(() => requestAnimationFrame(drawVP));
  const ro = new ResizeObserver(() => requestAnimationFrame(drawVP)); ro.observe(el);
  const toB = b => ({time: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v || 0});
  const volOf = b => ({time: b.time, value: b.volume, color: b.close >= b.open ? 'rgba(46,230,166,.35)' : 'rgba(255,95,126,.35)'});
  return {
    chart, candles, vol, drawVP,
    setBars(raw, upTo = Infinity) {
      state.bars = raw.map(toB); state.visibleUpTo = upTo;
      const vis = state.bars.filter(b => b.time <= upTo);
      candles.setData(vis); vol.setData(vis.map(volOf)); requestAnimationFrame(drawVP);
    },
    showUpTo(upTo) {
      state.visibleUpTo = upTo;
      const vis = state.bars.filter(b => b.time <= upTo);
      candles.setData(vis); vol.setData(vis.map(volOf)); requestAnimationFrame(drawVP);
    },
    updateLast(b) { const x = toB(b); const L = state.bars[state.bars.length - 1];
      if (L && L.time === x.time) state.bars[state.bars.length - 1] = x; else if (!L || x.time > L.time) state.bars.push(x); else return;
      candles.update(x); vol.update(volOf(x)); },
    stepLine(points, color, title, dash = 2) {
      const s = chart.addLineSeries({color, lineWidth: 2, lineType: 1, lineStyle: dash, priceLineVisible: false, lastValueVisible: true, title,
                                     crosshairMarkerVisible: false});
      s.setData(points); return s;
    },
    fit() { chart.timeScale().fitContent(); },
    destroy() { dead = true; ro.disconnect(); chart.remove(); }
  };
}

// Build step-line data for SL/TP over time from sltp history + plan; clipped to [t0, t1] on the bar grid.
export function stepPoints(changes, barTimes, t0, t1) {
  // changes: [{t (epoch s), v}] ordered; returns points at each bar time in [t0, t1] carrying last value
  if (!changes.length || !barTimes.length) return [];
  const pts = []; let i = 0, cur = null;
  for (const bt of barTimes) {
    if (bt < t0 - 60 || bt > t1) continue;
    while (i < changes.length && changes[i].t <= bt + 59) { cur = changes[i].v; i++; }
    if (cur != null && cur !== 0) pts.push({time: bt, value: cur});
  }
  return pts;
}
