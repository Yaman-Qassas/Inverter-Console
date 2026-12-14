import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeReadingTime, readingAge, looksLikeLocalTimeInUtc, observedReadingClock } from '../public/js/format.js';
import { CloudClient } from '../public/js/cloud.js';
import { dayEnergy, historyPeriod, summarizeHistory } from '../public/js/history.js';
import { buildDay, extractMetrics } from '../public/js/normalize.js';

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

test('inverter timezone interprets wall time without shifting an absolute timestamp', () => {
  const now = Date.parse('2026-06-15T02:04:00Z');
  const opts = { now, offsetSeconds: -18000 };
  const wallTime = readingAge('2026-06-14T21:00:00', now, opts);
  assert.equal(now - wallTime.date.getTime(), 4 * 60_000);
  const absolute = readingAge('2026-06-14T21:00:00Z', now, opts);
  assert.equal(now - absolute.date.getTime(), (5 * 60 + 4) * 60_000);
  assert.equal(looksLikeLocalTimeInUtc('2026-06-14T21:00:00Z', -18000, now, now), true);
  assert.equal(looksLikeLocalTimeInUtc('2026-06-14T21:00:00Z', -18000, now, now + 3600_000), false);
});

test('a five-hour discrepancy stays unverified until fresh uploads advance with the browser clock', () => {
  const samples = [
    { time: '2026-06-15T07:00:00Z', seenAt: Date.parse('2026-06-15T12:04:00Z') },
    { time: '2026-06-15T07:05:00Z', seenAt: Date.parse('2026-06-15T12:10:00Z') },
    { time: '2026-06-15T07:10:00Z', seenAt: Date.parse('2026-06-15T12:15:00Z') },
  ];
  assert.deepEqual(observedReadingClock(samples.slice(0, 2)), { date: null });
  assert.deepEqual(observedReadingClock(samples), { date: new Date('2026-06-15T12:10:00Z') });
  assert.deepEqual(observedReadingClock([samples[0], samples[0], samples[0]]), { date: null });
  const replay = ['07:00:00', '07:02:00', '07:04:00'].map((time, i) => ({
    time: `2026-06-15T${time}Z`, seenAt: Date.parse('2026-06-15T12:07:00Z') + i * 5000,
  }));
  assert.deepEqual(observedReadingClock(replay), { date: null });
  assert.equal(observedReadingClock([{ time: '2026-06-13T12:00:00Z', seenAt: samples[0].seenAt }]), null);
});

test('timezone lookup matches the datalogger and falls back to its plant when needed', async () => {
  const cloud = new CloudClient({});
  const dev = { pn: 'target', sn: 'inverter', plantId: 2 };
  let offset = -18000;
  cloud.request = async (action) => {
    if (action === 'queryCollectors') return { collector: [{ pn: 'other', timezone: 43200 }, { pn: 'target', timezone: offset }] };
    if (action === 'queryPlantInfo') return { address: { timezone: 0 } };
    if (action === 'queryPlantDeviceStatus') return { collector: [{ pn: 'target', device: [{ sn: 'other', comStatus: 1 }, { sn: 'inverter', comStatus: 0 }] }] };
    throw new Error(`Unexpected request ${action}`);
  };
  assert.deepEqual(await cloud.readingTimezone(dev), { plantId: 2, offsetSeconds: -18000 });
  offset = '';
  assert.deepEqual(await cloud.readingTimezone(dev), { plantId: 2, offsetSeconds: 0 });
  assert.equal(await cloud.reportsFreshReadings(dev, 2), false);
});

test('daily totals distinguish measured zero from absent and unmatched readings', () => {
  const start = { t: '2026-06-15T12:00:00', load: 1200, pv: 0, grid: 0 };
  const end = { ...start, t: '2026-06-15T12:05:00' };
  assert.deepEqual(dayEnergy([start]), { home: null, solar: null, grid: null, share: null });
  assert.deepEqual(dayEnergy([start, end]), { home: 0.1, solar: 0, grid: 0, share: 100 });
  assert.equal(dayEnergy([start, { ...end, grid: null }]).share, null);
  assert.equal(dayEnergy([start, end, { ...end, t: '2026-06-15T12:10:00', grid: null }]).share, null);
});

test('live data preserves missing power and combines solar inputs in watts', () => {
  const readings = [{ title: 'Battery voltage', val: 48 }, { title: 'Grid voltage', val: 230 }];
  const partial = extractMetrics(readings);
  assert.equal(partial.gridPower, null);
  assert.equal(partial.batteryPower, undefined);
  const m = extractMetrics([...readings,
    { title: 'PV1 Input Power', val: '1.2', unit: 'kW' },
    { title: 'PV2 Input Power', val: 300, unit: 'W' },
    { title: 'Load Power', val: 1600, unit: 'W' },
  ]);
  assert.equal(m.pvPower, 1500);
  assert.equal(m.gridPower, 100);
});
