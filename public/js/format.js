import { durationText, t, locale, isRTL } from './i18n.js';

/** Keep a number and its unit together, left to right, inside Arabic text. */
export const bidi = (s) => (isRTL() && s && s !== '–' ? `\u2066${s}\u2069` : s);

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// 'W' shows every power in whole watts (3,780 W); 'kW' switches to kilowatts above 1000 W.
let powerUnits = 'W';
export const setPowerUnits = (u) => (powerUnits = u === 'kW' ? 'kW' : 'W');

export function power(w, { signed = false } = {}) {
  if (!isNum(w)) return { v: '–', u: '' };
  const a = Math.abs(w);
  const sign = signed && w < 0 ? '−' : signed && w > 0 ? '+' : '';
  if (powerUnits === 'kW' && a >= 1000) return { v: sign + (a / 1000).toFixed(a >= 10000 ? 1 : 2), u: 'kW' };
  return { v: sign + Math.round(a).toLocaleString('en-US'), u: 'W' };
}
export const powerText = (w, o) => {
  const p = power(w, o);
  return p.u ? bidi(`${p.v} ${p.u}`) : p.v;
};
export const fixed = (v, d = 1) => (isNum(v) ? v.toFixed(d) : '–');
export const kwh = (v) => (isNum(v) ? (v >= 100 ? v.toFixed(0) : v.toFixed(1)) : '–');

/** Length of time in the current language. `gen`: Arabic genitive, for use after a preposition. */
export const duration = (hours, opts) => durationText(hours, opts);

export function ago(date) {
  const s = Math.max(0, (Date.now() - date.getTime()) / 1000);
  if (s < 60) return t('just now');
  if (s < 86400) return t('{d} ago', { d: durationText(s / 3600, { gen: true }) });
  return date.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
}

export const parseLocal = (s) => (s ? new Date(String(s).replace(' ', 'T')) : null);
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const hm = (d) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Energy in kWh from 5-minute style samples (trapezoid, gaps > 20 min skipped).
export function integrate(points, key) {
  let wh = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (!isNum(a[key]) || !isNum(b[key])) continue;
    const dt = (parseLocal(b.t) - parseLocal(a.t)) / 3600000;
    if (dt <= 0 || dt > 1 / 3) continue;
    wh += ((a[key] + b[key]) / 2) * dt;
  }
  return wh / 1000;
}
