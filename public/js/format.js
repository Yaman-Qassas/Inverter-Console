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
  return t('{d} ago', { d: durationText(Math.floor(s / 60) / 60, { gen: true }) });
}

export const parseLocal = (s) => (s ? new Date(String(s).replace(' ', 'T')) : null);
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function normalizeReadingTime(raw) {
  if (raw == null || raw === '') return null;
  const text = String(raw).trim();
  if (typeof raw === 'number' || /^\d{10,13}$/.test(text)) {
    const n = Number(text);
    const date = new Date(Math.abs(n) < 1e12 ? n * 1000 : n);
    return isNum(date.getTime()) && n > 0 ? date.toISOString() : null;
  }
  return text.replace(' ', 'T');
}

export const isReadingWallTime = (time) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(time || '');

function readingTimestamp(time, offsetSeconds) {
  if (isReadingWallTime(time) && isNum(offsetSeconds)) return Date.parse(`${time}Z`) - offsetSeconds * 1000;
  return parseLocal(time)?.getTime();
}

export function observedReadingClock(samples, offsetSeconds) {
  const minute = 60_000;
  const readings = samples.slice(-3).map(({ time, seenAt }) => {
    const stamp = readingTimestamp(time, offsetSeconds);
    const lag = seenAt - stamp;
    const correction = Math.floor(lag / (15 * minute)) * 15 * minute;
    const delay = lag - correction;
    const candidate = Math.abs(correction) >= 30 * minute && Math.abs(correction) <= 26 * 3600_000
      && delay >= 0 && delay <= 10 * minute;
    return { stamp, seenAt, correction: candidate ? correction : null };
  });
  const latest = readings.at(-1);
  if (latest?.correction == null) return null;
  const advancesWithUploads = readings.length === 3 && readings.every((item, i) => {
    if (item.correction !== latest.correction) return false;
    if (i === 0) return true;
    const previous = readings[i - 1];
    const clockStep = item.stamp - previous.stamp;
    const observedStep = item.seenAt - previous.seenAt;
    return clockStep >= 2 * minute && clockStep <= 15 * minute
      && observedStep >= 2 * minute && observedStep <= 15 * minute
      && Math.abs(clockStep - observedStep) <= 2 * minute;
  });
  // A snapshot alone can't distinguish a shifted clock from delayed data.
  return { date: advancesWithUploads ? new Date(latest.stamp + latest.correction) : null };
}

export function looksLikeLocalTimeInUtc(time, offsetSeconds, firstSeen, now = Date.now()) {
  if (!time?.endsWith('Z') || !offsetSeconds || !isNum(firstSeen)) return false;
  const timestamp = Date.parse(time);
  const rawAge = firstSeen - timestamp;
  const plantAge = rawAge + offsetSeconds * 1000;
  const uploadWindow = 10 * 60_000;
  // This only identifies a candidate. The cloud must also confirm the inverter is reporting.
  return Math.abs(rawAge) > 2 * uploadWindow && plantAge >= 0 && plantAge <= uploadWindow && now - firstSeen <= uploadWindow;
}

export function readingAge(time, firstSeen, { now = Date.now(), correctionHours = 0, offsetSeconds = null } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(time || '')) return null;
  const useInverterZone = !correctionHours && isNum(offsetSeconds) && isReadingWallTime(time);
  const stamp = readingTimestamp(time, correctionHours ? null : offsetSeconds) + correctionHours * 3600_000;
  if (!isNum(stamp) || stamp > now) return null;
  const hasZone = useInverterZone || /(?:Z|[+-]\d{2}:?\d{2})$/i.test(time);
  // A large difference at first observation may be a clock or timezone mismatch.
  if (!hasZone && !correctionHours && (stamp > firstSeen || firstSeen - stamp > 45 * 60_000)) return null;
  return { date: new Date(stamp), approximate: !hasZone || correctionHours !== 0 };
}
// ---- time of day: 24-hour (13:45) or 12-hour (1:45 PM / 1:45 م) ----
let clock24 = true;
export const setClockFormat = (c) => (clock24 = c !== '12');
/** The user's device default, used until they pick one. */
export const deviceClockFormat = () => {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 ? '12' : '24';
  } catch {
    return '24';
  }
};
const pad = (n) => String(n).padStart(2, '0');
// Arabic 12-hour times read right to left ("4:55 ص" shows as on Arabic phones), so they're
// isolated as a right-to-left unit; that also keeps them intact inside left-to-right charts.
const iso12 = (s) => (isRTL() ? `\u2067${s}\u2069` : s);
const ampm = (h) => (h % 24 < 12 ? (isRTL() ? 'ص' : 'AM') : isRTL() ? 'م' : 'PM');
/** Hours 0–24 and minutes as text, e.g. "13:45" or "1:45 PM". */
export function hm(h, m = 0) {
  if (clock24) return `${pad(h)}:${pad(m)}`;
  const h12 = h % 12 || 12;
  return iso12(`${h12}:${pad(m)} ${ampm(h)}`);
}
/** A fraction of the day (0 = midnight, 1 = the next midnight) as a time. */
export function timeOfDay(f) {
  const mins = Math.round(f * 1440);
  return hm(Math.floor(mins / 60), mins % 60);
}
/** Short axis label: "06:00" or "6 AM". */
export function axisTime(f) {
  const mins = Math.round(f * 1440);
  const h = Math.floor(mins / 60), m = mins % 60;
  if (clock24 || m) return hm(h, m);
  return iso12(`${h % 12 || 12} ${ampm(h)}`);
}
/** The time part of a "yyyy-mm-ddTHH:MM:SS" reading timestamp. */
export const stampTime = (t) => hm(Number(t.slice(11, 13)), Number(t.slice(14, 16)));
/** A Date's time, or date and time, in the chosen format. */
export const clockTime = (d) => d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit', hour12: !clock24 });
export const clockDateTime = (d) =>
  d.toLocaleString(locale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: !clock24 });

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Energy in kWh from 5-minute style samples (trapezoid, gaps > 20 min skipped).
export function integrate(points, key) {
  return energySummary(points, key).kwh;
}

export function energySummary(points, key, time = (p) => parseLocal(p.t)) {
  let wh = 0;
  let hours = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (!isNum(a[key]) || !isNum(b[key])) continue;
    const dt = (time(b) - time(a)) / 3600000;
    if (!isNum(dt) || dt <= 0 || dt > 1 / 3) continue;
    hours += dt;
    wh += ((a[key] + b[key]) / 2) * dt;
  }
  return { kwh: wh / 1000, hours };
}
