// Grid availability from a day's readings: when the grid was on, off, or unknown.
// Times are fractions of the day (0 = 00:00, 1 = 24:00) on the inverter's clock.
import { parseLocal, isNum } from './format.js';

export const GRID_ON_VOLTS = 90; // below this the inverter has no usable grid
const GAP = 20 / (24 * 60); // a hole longer than 20 minutes is "unknown"

/**
 * @param {{t:string, gv:number|null}[]} points  day history, sorted by time
 * @param {string} date  yyyy-mm-dd
 * @param {number} endF  where the day ends for this view: "now" for today, 1 for past days
 * @returns {{available:boolean, segs:{up:boolean|null, from:number, to:number}[], on:number, off:number,
 *            unknown:number, outages:{from:number,to:number,ongoing:boolean}[]}}  durations in hours
 */
export function gridTimeline(points, date, endF = 1) {
  const start = parseLocal(`${date}T00:00:00`).getTime();
  const samples = points
    .filter((p) => isNum(p.gv))
    .map((p) => ({ f: (parseLocal(p.t).getTime() - start) / 86400000, up: p.gv >= GRID_ON_VOLTS }))
    .filter((s) => s.f >= 0 && s.f <= 1);
  return gridTimelineFromSamples(samples, endF, endF < 1);
}

// Fractions are measured in days from the start of either a day or a date range.
export function gridTimelineFromSamples(samples, endF, partial = false) {
  const empty = { available: false, segs: [], on: 0, off: 0, unknown: endF * 24, outages: [] };
  if (!samples.length) return empty;

  const segs = [];
  const push = (up, from, to) => {
    const last = segs.at(-1);
    if (last && last.up === up && Math.abs(last.to - from) < 1e-9) last.to = to;
    else if (to > from) segs.push({ up, from, to });
  };
  // Before the first reading
  if (samples[0].f > GAP) push(null, 0, samples[0].f);
  let prev = { ...samples[0], f: samples[0].f <= GAP ? 0 : samples[0].f };
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i];
    if (s.f - samples[i - 1].f > GAP + 1e-9) {
      push(prev.up, prev.f, samples[i - 1].f);
      push(null, samples[i - 1].f, s.f);
      prev = s;
      continue;
    }
    if (s.up !== prev.up) {
      // The change happened between two readings; place it at the new one.
      push(prev.up, prev.f, s.f);
      prev = s;
    }
  }
  const lastF = samples.at(-1).f;
  const end = Math.max(endF, lastF);
  if (end - lastF <= GAP) push(prev.up, prev.f, end);
  else {
    push(prev.up, prev.f, lastF);
    push(null, lastF, end);
  }

  const hours = (seg) => (seg.to - seg.from) * 24;
  const sum = (up) => segs.filter((s) => s.up === up).reduce((a, s) => a + hours(s), 0);
  const outages = segs
    .map((s, i) => ({ ...s, i }))
    .filter((s) => s.up === false)
    .map((s) => ({ from: s.from, to: s.to, ongoing: s.i === segs.length - 1 && partial }));
  return { available: true, segs, on: sum(true), off: sum(false), unknown: sum(null), outages };
}

/**
 * How long the grid has been in its current state, in hours.
 * @param {ReturnType<typeof gridTimeline>} today
 * @param {ReturnType<typeof gridTimeline>|null} yesterday  used when today's state started before midnight
 * @param {boolean|null} liveUp  what the latest live reading says
 * @param {number} nowF  "now" as a fraction of today
 * @returns {{up:boolean, since:number, hours:number, beforeYesterday:boolean}|null} since is a day fraction (negative = yesterday)
 */
export function gridStreak(today, yesterday, liveUp, nowF) {
  if (liveUp === null || liveUp === undefined) return null;
  const segs = today.segs;
  let j = segs.length - 1;
  while (j >= 0 && segs[j].up === null) j--;
  if (j < 0) return null;
  const last = segs[j];
  if (last.up !== liveUp) return { up: liveUp, since: Math.min(last.to, nowF), hours: Math.max(0, nowF - last.to) * 24, beforeYesterday: false };
  // Walk back through this run; gaps in the data don't count as a change.
  let k = j;
  while (k > 0 && (segs[k - 1].up === liveUp || segs[k - 1].up === null)) k--;
  while (segs[k].up === null) k++;
  let since = segs[k].from;
  let beforeYesterday = false;
  if (since <= 1e-6) {
    const ys = yesterday?.segs || [];
    let i = ys.length - 1;
    while (i >= 0 && ys[i].up === null) i--;
    if (i >= 0 && ys[i].up === liveUp) {
      while (i > 0 && (ys[i - 1].up === liveUp || ys[i - 1].up === null)) i--;
      while (ys[i].up === null) i++;
      since = ys[i].from - 1;
      beforeYesterday = ys[i].from <= 1e-6;
    } else if (i < 0) beforeYesterday = true;
  }
  return { up: liveUp, since, hours: Math.max(0, nowF - since) * 24, beforeYesterday };
}
