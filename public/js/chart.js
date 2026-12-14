// Small, dependency-free SVG time-of-day line chart.
// - Hover (mouse) or tap (touch) shows a crosshair and values, synced across a group.
// - Drag across a chart to zoom to that time range; double-click to reset.
//   All charts in a group share the zoom. Touch: drag sideways (vertical swipes still scroll).
// - Series can be hidden; the y-axis then rescales to what is left.
import { esc, parseLocal, isNum, powerText, timeOfDay, axisTime, stampTime } from './format.js';
import { t, isRTL } from './i18n.js';

const NS = 'http://www.w3.org/2000/svg';
const bus = new EventTarget();
const zooms = new Map(); // group -> { from, to } as fractions of the day
const MIN_SPAN = 15 / (24 * 60); // 15 minutes
let clipSeq = 0;

export function getZoom(group) {
  return zooms.get(group) || { from: 0, to: 1 };
}
export function setZoom(group, range) {
  if (!range || (range.from <= 0 && range.to >= 1)) zooms.delete(group);
  else {
    let from = Math.max(0, Math.min(range.from, range.to));
    let to = Math.min(1, Math.max(range.from, range.to));
    if (to - from < MIN_SPAN) {
      const mid = (from + to) / 2;
      from = Math.max(0, mid - MIN_SPAN / 2);
      to = Math.min(1, from + MIN_SPAN);
    }
    zooms.set(group, { from, to });
  }
  bus.dispatchEvent(new CustomEvent('zoom', { detail: { group } }));
}
export function onZoom(group, fn) {
  const h = (e) => e.detail.group === group && fn(getZoom(group));
  bus.addEventListener('zoom', h);
  return () => bus.removeEventListener('zoom', h);
}
/** Redraw every chart (e.g. after a series was shown or hidden). */
export function redrawCharts() {
  bus.dispatchEvent(new Event('redraw'));
}

function niceMax(v, unit) {
  if (unit === '%') return 100;
  if (!isNum(v) || v <= 0) return unit === 'W' ? 500 : 1;
  const step = v <= 600 ? 100 : v <= 1200 ? 250 : v <= 3000 ? 500 : 1000;
  return Math.ceil((v * 1.08) / step) * step;
}
function tickFmt(v, unit) {
  if (unit === '%') return `${v}%`;
  return powerText(v, { signed: v < 0 });
}
function el(name, attrs = {}, parent) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}
export const formatDayFraction = timeOfDay;

/**
 * @param {HTMLElement} host
 * @param {{date:string, points:object[], series:{key,label,color,dash?,area?,areaFill?}[], unit:'W'|'%'|'V',
 *          height?:number, group:string, fmt:(v:number)=>string, isHidden?:(key)=>boolean,
 *          yMin?:number, yMax?:number, tickFmt?:(v)=>string}} opts
 */
export function lineChart(host, opts) {
  host.classList.add('chart');
  host.innerHTML = '';
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.hidden = true;
  const svg = el('svg', { role: 'img' });
  // A native range gives keyboard and screen reader users the same synced readout.
  const cursor = document.createElement('input');
  cursor.type = 'range';
  cursor.className = 'sr-only';
  cursor.min = '0';
  cursor.dir = 'ltr';
  cursor.setAttribute('aria-label', t('Explore readings on {date}', { date: opts.date }));
  host.append(svg, tip, cursor);
  svg.setAttribute('aria-label', t('{series} on {date}', { series: opts.series.map((s) => s.label).join(isRTL() ? '، ' : ', '), date: opts.date }));

  const dayStart = parseLocal(`${opts.date}T00:00:00`).getTime();
  const DAY = 24 * 3600 * 1000;
  const pts = opts.points.map((p) => ({ ...p, _x: (parseLocal(p.t).getTime() - dayStart) / DAY }));
  const clipId = `clip${++clipSeq}`;
  let layout = null;
  let hoverF = null;
  let samples = [];
  const hover = (f) => bus.dispatchEvent(new CustomEvent('hover', { detail: { group: opts.group, f } }));
  const inspect = () => hover(samples[cursor.valueAsNumber]?._x ?? null);
  cursor.addEventListener('input', inspect);
  cursor.addEventListener('focus', inspect);
  cursor.addEventListener('blur', () => hover(null));
  cursor.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hover(null);
  });
  const dismiss = (event) => {
    if (!tip.hidden && !event.target.closest('.chart')) hover(null);
  };
  document.addEventListener('pointerdown', dismiss);

  const visible = () => opts.series.filter((s) => !opts.isHidden?.(s.key));

  function draw() {
    const W = host.clientWidth || 600;
    const H = opts.height || 240;
    // On narrow screens the chart uses the full width: scale labels sit inside the plot and
    // the line names at the right edge are dropped (the legend above names the lines).
    const compact = W < 560;
    const m = compact ? { l: 2, r: 2, t: 18, b: 24 } : { l: 62, r: 70, t: 10, b: 26 };
    const iw = Math.max(40, W - m.l - m.r), ih = H - m.t - m.b;
    const z = getZoom(opts.group);
    const span = z.to - z.from;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('height', H);
    svg.innerHTML = '';
    const series = visible();
    samples = pts.filter((p) => p._x >= z.from && p._x <= z.to && series.some((s) => isNum(p[s.key])));
    cursor.disabled = !samples.length;
    cursor.max = String(Math.max(0, samples.length - 1));
    if (hoverF === null) cursor.value = '0';

    // Scale to what is visible: shown series, inside the zoomed range.
    let maxV = 0, minV = 0, any = false;
    for (const p of pts) {
      if (p._x < z.from - 0.01 || p._x > z.to + 0.01) continue;
      for (const s of series) if (isNum(p[s.key])) {
        any = true;
        maxV = Math.max(maxV, p[s.key]);
        minV = Math.min(minV, p[s.key]);
      }
    }
    const yMin = opts.yMin ?? (minV < 0 ? -niceMax(-minV, opts.unit) : 0);
    const yMax = opts.yMax ?? niceMax(maxV, opts.unit);
    const x = (f) => m.l + ((f - z.from) / span) * iw;
    const fAt = (px) => z.from + ((px - m.l) / iw) * span;
    const y = (v) => m.t + ih - ((Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin)) * ih;

    const defs = el('defs', {}, svg);
    el('rect', { x: m.l, y: m.t - 4, width: iw, height: ih + 8 }, el('clipPath', { id: clipId }, defs));

    // Grid + y ticks
    const yTicks = yMin < 0 ? [yMin, 0, yMax / 2, yMax] : [yMin, (yMin + yMax) / 2, yMax];
    const base = yMin < 0 ? 0 : yMin;
    const inside = [];
    for (const t of yTicks) {
      el('line', { class: t === base ? 'baseline' : 'gridline', x1: m.l, x2: m.l + iw, y1: y(t), y2: y(t) }, svg);
      const label = opts.tickFmt ? opts.tickFmt(t) : tickFmt(t, opts.unit);
      if (compact) inside.push({ y: y(t) - 5, label }); // drawn after the lines, so they stay readable
      else el('text', { class: 'tick', x: m.l - 8, y: y(t) + 4, 'text-anchor': 'end' }, svg).textContent = label;
    }
    // x ticks: pick a step that leaves ~80px per label
    const hours = span * 24;
    const step = [0.25, 0.5, 1, 2, 3, 6].find((s) => (hours / s) * 80 <= iw) || 6;
    const stepF = step / 24;
    for (let f = Math.ceil(z.from / stepF - 1e-9) * stepF; f <= z.to + 1e-9; f += stepF) {
      const px = x(f);
      const anchor = px - m.l < 20 ? 'start' : m.l + iw - px < 20 ? 'end' : 'middle';
      el('text', { class: 'tick', x: px, y: H - 6, 'text-anchor': anchor }, svg).textContent = axisTime(f);
    }

    const plot = el('g', { 'clip-path': `url(#${clipId})` }, svg);
    const ends = [];
    for (const s of series) {
      const segs = [];
      let cur = [];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const gap = i > 0 && (p._x - pts[i - 1]._x) * 24 * 60 > 20;
        if (!isNum(p[s.key]) || gap) {
          if (cur.length) segs.push(cur);
          cur = [];
        }
        if (isNum(p[s.key])) cur.push([x(p._x), y(p[s.key]), p._x]);
      }
      if (cur.length) segs.push(cur);
      for (const seg of segs) {
        const d = seg.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join('');
        if (s.area && seg.length > 1) {
          el('path', { d: `${d}L${seg.at(-1)[0].toFixed(1)},${y(base)}L${seg[0][0].toFixed(1)},${y(base)}Z`, fill: s.areaFill || 'none', stroke: 'none' }, plot);
        }
        const line = el('path', { d, class: 'series-line', stroke: s.color }, plot);
        if (s.dash) line.setAttribute('stroke-dasharray', '5 4');
      }
      // Label the line at its last point inside the view.
      let last = null;
      for (const seg of segs) for (const pt of seg) if (pt[2] >= z.from && pt[2] <= z.to) last = pt;
      if (last) ends.push({ s, x: last[0], y: last[1] });
    }
    if (compact) {
      ends.length = 0;
      for (const tk of inside) el('text', { class: 'tick tick-in', x: m.l + 4, y: tk.y, 'text-anchor': 'start' }, svg).textContent = tk.label;
    }
    ends.sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
    for (const e of ends) {
      el('text', { class: 'end-label', x: Math.min(e.x + 8, W - m.r + 8), y: e.y + 4 }, svg).textContent = e.s.label;
    }
    if (!any) {
      el('text', { class: 'tick', x: m.l + iw / 2, y: m.t + ih / 2, 'text-anchor': 'middle' }, svg).textContent =
        series.length ? t('No readings in this time range') : t('All lines are hidden');
    }

    // Hover + selection layer
    const xhair = el('line', { class: 'xhair', y1: m.t, y2: m.t + ih, visibility: 'hidden' }, svg);
    const dots = series.map((s) => el('circle', { r: 4.5, class: 'hover-dot', fill: s.color, visibility: 'hidden' }, svg));
    const sel = el('rect', { class: 'selection', y: m.t, height: ih, visibility: 'hidden' }, svg);
    const hit = el('rect', { class: 'hit', x: m.l, y: 0, width: iw, height: H, fill: 'transparent' }, svg);
    layout = { x, y, m, iw, ih, W, xhair, dots, series, z };

    let drag = null; // { id, x0, moved }
    const localX = (ev) => ev.clientX - svg.getBoundingClientRect().left;

    hit.addEventListener('pointerdown', (ev) => {
      if (ev.button > 0) return;
      drag = { id: ev.pointerId, x0: localX(ev), moved: false };
      hit.setPointerCapture?.(ev.pointerId);
      hover(fAt(localX(ev)));
    });
    hit.addEventListener('pointermove', (ev) => {
      const px = Math.min(m.l + iw, Math.max(m.l, localX(ev)));
      if (drag && drag.id === ev.pointerId) {
        if (!drag.moved && Math.abs(px - drag.x0) > 8) drag.moved = true;
        if (drag.moved) {
          sel.setAttribute('x', Math.min(drag.x0, px));
          sel.setAttribute('width', Math.abs(px - drag.x0));
          sel.setAttribute('visibility', 'visible');
          hover(null);
          return;
        }
      }
      if (ev.pointerType === 'mouse' || drag) hover(fAt(px));
    });
    const end = (ev, cancel) => {
      if (!drag || drag.id !== ev.pointerId) return;
      const moved = drag.moved;
      const x0 = drag.x0;
      drag = null;
      sel.setAttribute('visibility', 'hidden');
      if (cancel) return hover(null);
      if (moved) {
        const px = Math.min(m.l + iw, Math.max(m.l, localX(ev)));
        setZoom(opts.group, { from: fAt(Math.min(x0, px)), to: fAt(Math.max(x0, px)) });
      }
    };
    hit.addEventListener('pointerup', (ev) => end(ev, false));
    hit.addEventListener('pointercancel', (ev) => end(ev, true));
    hit.addEventListener('pointerleave', (ev) => {
      if (ev.pointerType === 'mouse' && !drag) hover(null);
    });
    hit.addEventListener('dblclick', () => setZoom(opts.group, null));
    if (hoverF !== null) showAt(hoverF);
  }

  function showAt(f) {
    hoverF = f;
    if (!layout) return;
    const { x, y, xhair, dots, W, series, z } = layout;
    const hide = () => {
      xhair.setAttribute('visibility', 'hidden');
      dots.forEach((d) => d.setAttribute('visibility', 'hidden'));
      tip.hidden = true;
    };
    if (f === null || !pts.length || f < z.from || f > z.to || !series.length) return hide();
    let best = 0;
    for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i]._x - f) < Math.abs(pts[best]._x - f)) best = i;
    const p = pts[best];
    if (p._x < z.from || p._x > z.to || Math.abs(p._x - f) > 30 / (24 * 60)) return hide();
    const index = samples.indexOf(p);
    if (index >= 0) {
      cursor.value = String(index);
      const values = series.filter((s) => isNum(p[s.key])).map((s) => `${s.label} ${opts.fmt(p[s.key])}`);
      cursor.setAttribute('aria-valuetext', [stampTime(p.t), ...values].join(isRTL() ? '، ' : ', '));
    }
    const px = x(p._x);
    xhair.setAttribute('x1', px);
    xhair.setAttribute('x2', px);
    xhair.setAttribute('visibility', 'visible');
    series.forEach((s, i) => {
      if (isNum(p[s.key])) {
        dots[i].setAttribute('cx', px);
        dots[i].setAttribute('cy', y(p[s.key]));
        dots[i].setAttribute('visibility', 'visible');
      } else dots[i].setAttribute('visibility', 'hidden');
    });
    const rows = series
      .map((s) => ({ s, v: p[s.key] }))
      .sort((a, b) => (b.v ?? -Infinity) - (a.v ?? -Infinity))
      .map(({ s, v }) => `<div class="row"><span><i class="swatch" style="--c:${s.color}"></i>${esc(s.label)}</span><span class="num">${isNum(v) ? esc(opts.fmt(v)) : '–'}</span></div>`)
      .join('');
    tip.innerHTML = `<b>${esc(stampTime(p.t))}</b>${rows}`;
    tip.hidden = false;
    tip.style.top = `${layout.m.t}px`;
    const width = tip.offsetWidth;
    const left = px > W / 2 ? px - width - 14 : px + 14;
    tip.style.left = `${Math.max(0, Math.min(left, W - width))}px`;
  }

  const onHover = (e) => e.detail.group === opts.group && showAt(e.detail.f);
  const onZoomEv = (e) => e.detail.group === opts.group && draw();
  bus.addEventListener('hover', onHover);
  bus.addEventListener('zoom', onZoomEv);
  bus.addEventListener('redraw', draw);
  const ro = new ResizeObserver(() => draw());
  ro.observe(host);
  draw();

  return {
    destroy() {
      ro.disconnect();
      document.removeEventListener('pointerdown', dismiss);
      bus.removeEventListener('hover', onHover);
      bus.removeEventListener('zoom', onZoomEv);
      bus.removeEventListener('redraw', draw);
    },
  };
}
