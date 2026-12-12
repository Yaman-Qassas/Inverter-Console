import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeReadingTime, readingAge } from '../public/js/format.js';
import { historyPeriod, summarizeHistory } from '../public/js/history.js';
import { buildDay } from '../public/js/normalize.js';

test('history periods follow calendar boundaries and stop at today', () => {
  const week = historyPeriod('week', '2026-01-01', '2026-01-02');
  assert.deepEqual(week, {
    start: '2025-12-29', nextStart: '2026-01-05',
    dates: ['2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02'],
  });
  const month = historyPeriod('month', '2024-02-15', '2024-03-10');
  assert.equal(month.dates.length, 29);
  assert.equal(month.dates.at(-1), '2024-02-29');
});

test('an outage stays continuous across midnight when readings support it', () => {
  const days = [
    { date: '2026-06-14', points: [
      { t: '2026-06-14T23:50:00', gv: 230 }, { t: '2026-06-14T23:55:00', gv: 0 },
    ] },
    { date: '2026-06-15', points: [
      { t: '2026-06-15T00:00:00', gv: 0 }, { t: '2026-06-15T00:10:00', gv: 230 },
    ] },
  ];
  const { timeline } = summarizeHistory(days, 1);
  assert.equal(timeline.outages.length, 1);
  assert.equal(Math.round(timeline.off * 60), 15);

  days[1].points[0].t = '2026-06-15T00:30:00';
  days[1].points[1].t = '2026-06-15T00:40:00';
  const gap = summarizeHistory(days, 1).timeline;
  assert.equal(Math.round(gap.off * 60), 10);
  assert.ok(gap.unknown > timeline.unknown);
});

test('energy coverage distinguishes known zero production from missing data', () => {
  const { energy, timeline, hours } = summarizeHistory([
    { date: '2026-06-14' },
    { date: '2026-06-15', points: [
      { t: '2026-06-15T00:00:00', pv: 0 }, { t: '2026-06-15T00:05:00', pv: 0 },
      { t: '2026-06-15T04:00:00', pv: 1500 },
    ] },
  ], 0.5);
  assert.equal(hours, 36);
  assert.deepEqual(energy.pv, { kwh: 0, hours: 5 / 60 });
  assert.deepEqual(energy.grid, { kwh: 0, hours: 0 });
  assert.equal(timeline.unknown, hours);
});

test('history needs enough readings to estimate grid power during grid availability', () => {
  const titles = ['Time', 'Grid Voltage', 'PV Power', 'Load Power'].map((title) => ({ title }));
  const points = buildDay({ titles, rows: [
    ['2026-06-15 12:00:00', 230, '', ''],
    ['2026-06-15 12:05:00', 230, 200, 1000],
    ['2026-06-15 12:10:00', 0, '', ''],
  ] });
  assert.deepEqual(points.map(({ grid }) => grid), [null, 800, 0]);
});

test('reading age uses timestamp, rejects future and ambiguous times', () => {
  const now = Date.parse('2026-06-15T12:04:00Z');
  const stamp = '2026-06-15T12:00:00.000Z';
  assert.equal(normalizeReadingTime(Date.parse(stamp) / 1000), stamp);
  assert.equal(normalizeReadingTime(Date.parse(stamp)), stamp);
  const actual = readingAge('2026-06-15T15:00:00+03:00', now, { now });
  assert.equal(now - actual.date.getTime(), 4 * 60000);
  assert.equal(actual.approximate, false);
  assert.equal(readingAge('2026-06-15T12:05:00Z', now, { now }), null);
  assert.equal(readingAge('2026-06-13T06:00:00', now, { now }), null);
  assert.equal(readingAge(null, now, { now }), null);
});

test('an explicit clock correction removes a five-hour shift without hiding uncorrected stale readings', () => {
  const now = Date.parse('2026-06-15T02:04:00Z');
  const reported = '2026-06-14T21:00:00Z';
  const uncorrected = readingAge(reported, now, { now });
  assert.equal(now - uncorrected.date.getTime(), (5 * 60 + 4) * 60_000);
  const corrected = readingAge(reported, now, { now, correctionHours: 5 });
  assert.equal(now - corrected.date.getTime(), 4 * 60_000);
  assert.equal(corrected.approximate, true);
  assert.equal(readingAge(reported, now, { now, correctionHours: 6 }), null);
});
