import { energySummary, isNum } from './format.js';
import { GRID_ON_VOLTS, gridTimelineFromSamples } from './grid.js';

const DAY_MS = 86400000;

export function calendarDate(date) {
  const d = new Date(`${date}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && isNum(d.getTime()) && d.toISOString().slice(0, 10) === date ? d : null;
}

export function shiftDate(date, days) {
  return new Date(calendarDate(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

export function historyPeriod(period, date, today) {
  const d = calendarDate(date);
  if (period === 'week') d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  else d.setUTCDate(1);
  const start = d.toISOString().slice(0, 10);
  const next = new Date(d);
  if (period === 'week') next.setUTCDate(next.getUTCDate() + 7);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  const nextStart = next.toISOString().slice(0, 10);
  const dates = [];
  for (let date = start; date < nextStart && date <= today; date = shiftDate(date, 1)) dates.push(date);
  return { start, nextStart, dates };
}

// History is displayed on the datalogger's wall clock. Interpret its recorded
// day and time consistently, even if the viewer's timezone changes clocks that day.
function historyTime(point) {
  const text = point.t.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?/)?.[0];
  return text ? Date.parse(`${text}Z`) : NaN;
}

// Do not present missing intervals as measured zero generation or full independence.
export function dayEnergy(points) {
  const total = (key) => {
    const { kwh, hours } = energySummary(points, key, historyTime);
    return hours ? kwh : null;
  };
  const solar = total('pv'), home = total('load'), grid = total('grid');
  const paired = points.every((point) => isNum(point.load) === isNum(point.grid));
  const share = home > 0 && grid !== null && paired
    ? Math.max(0, Math.min(100, Math.round((1 - grid / home) * 100))) : null;
  return { solar, home, grid, share };
}

export function summarizeHistory(days, endOfLastDay) {
  const start = calendarDate(days[0].date).getTime();
  const energy = { pv: { kwh: 0, hours: 0 }, grid: { kwh: 0, hours: 0 } };
  const gridSamples = [];
  let end = days.length - 1 + endOfLastDay;
  for (const { date, points = [] } of days) {
    const samples = points.filter((p) => p.t.startsWith(`${date}T`) && isNum(historyTime(p)));
    for (const [key, total] of Object.entries(energy)) {
      const day = energySummary(samples, key, historyTime);
      total.kwh += day.kwh;
      total.hours += day.hours;
    }
    for (const p of samples) {
      const f = (historyTime(p) - start) / DAY_MS;
      end = Math.max(end, f);
      if (isNum(p.gv)) gridSamples.push({ f, up: p.gv >= GRID_ON_VOLTS });
    }
  }
  const timeline = gridTimelineFromSamples(gridSamples, end, end < days.length);
  return { energy, timeline, hours: end * 24 };
}
