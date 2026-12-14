// Turns the vendor's free-form readings into the handful of numbers the
// dashboard needs. Titles differ between collector firmwares ("PV Input
// Power", "PV1 Charging Power", "bt_input_power"...), so matching is by
// pattern on both the title and the id.

import { GRID_ON_VOLTS } from './grid.js';

const num = (v) => {
  if (v === null || v === undefined) return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

const clean = (s) => String(s || '').toLowerCase().replace(/[_\s]+/g, ' ').trim();
const NOT_LIVE = /(rat(ed|ing)|nominal|nonimal|max|cut|bulk|float|comeback|equali|setting|point|range)/;

// Each matcher: [metric, regex on title or id, optional extra test]
const MATCHERS = [
  ['pvVoltage', /^(pv ?\d? ?(input )?voltage|bt voltage 1|pv voltage)$/],
  ['pvCurrent', /^(pv ?\d? ?(input )?current|pv input current)$/],
  ['batteryVoltage', /^(bt )?battery voltage$/],
  ['batterySoc', /^(bt )?(battery (capacity|soc|level|percentage)|state of charge|soc)$/],
  ['chargeCurrent', /^(bt )?battery charg(ing|e) current$/],
  ['dischargeCurrent', /^(bt )?battery discharg(e|ing) current$/],
  ['gridVoltage', /^(bt )?((grid|ac input|mains|utility)( ac)? voltage)$/],
  ['gridFrequency', /^(bt )?((grid|ac input|mains|utility)( ac)? frequency)$/],
  ['gridPower', /^((grid|ac input|mains|utility) (input )?(active )?power)$/],
  ['outputVoltage', /^(bt )?((ac )?output voltage)$/],
  ['outputFrequency', /^(bt )?((ac )?output frequency|grid ac frequency)$/],
  ['loadPower', /^(bt )?((ac )?output active power|load (active )?power( sole)?|load active power sole)$/],
  ['loadApparent', /^(bt )?((ac )?output apparent power|load apparent power)$/],
  ['loadPercent', /^(bt )?((ac )?output load( percent)?|load percent(age)?|output load percent)$/],
  ['temperature', /(heat ?sink|inverter|internal|max) temperature|^temperature$/],
  ['busVoltage', /^bus voltage$/],
];
const PV_POWER = /^pv ?(\d)? ?(input |charg(ing|e) )?power$|^bt input power$/;
const MODE = /^(working state|operating mode|work(ing)? mode|machine state|mode)$/;
const STATUS = /^(battery|pv|mains|grid|load) status$/;

function matchMetric(key) {
  for (const [metric, re] of MATCHERS) if (re.test(key)) return metric;
  return null;
}

export function extractMetrics(readings) {
  const m = {};
  const pv = {};
  const statuses = {};
  const seen = new Set();
  for (const r of readings) {
    const keys = [clean(r.title), clean(r.id)].filter(Boolean);
    if (keys.some((k) => NOT_LIVE.test(k))) continue;
    for (const key of keys) {
      const pvm = key.match(PV_POWER);
      if (pvm) {
        const idx = pvm[1] || '1';
        if (pv[idx] === undefined) {
          const value = num(r.val);
          pv[idx] = value !== null && /^kw$/i.test(r.unit) ? value * 1000 : value;
        }
        break;
      }
      if (MODE.test(key) && m.mode === undefined) {
        m.mode = String(r.val);
        break;
      }
      if (STATUS.test(key)) {
        statuses[key.split(' ')[0]] = String(r.val);
        break;
      }
      const metric = matchMetric(key);
      if (metric && !seen.has(metric)) {
        const v = num(r.val);
        if (v !== null) {
          seen.add(metric);
          m[metric] = /kw$/i.test(r.unit) ? v * 1000 : v;
        }
        break;
      }
    }
  }
  const pvVals = Object.values(pv).filter((v) => v !== null);
  m.pvPower = pvVals.length ? pvVals.reduce((a, b) => a + b, 0) : null;
  if ((m.pvPower === null || m.pvPower === undefined) && m.pvVoltage != null && m.pvCurrent != null) {
    m.pvPower = Math.round(m.pvVoltage * m.pvCurrent);
  }
  if (m.batteryVoltage != null && (m.chargeCurrent != null || m.dischargeCurrent != null)) {
    const net = (m.chargeCurrent || 0) - (m.dischargeCurrent || 0);
    m.batteryPower = Math.round(m.batteryVoltage * net); // + charging, - discharging
  }
  if (m.gridPower == null) {
    // Not reported by most Voltronic collectors; estimate from the balance.
    const est = (m.loadPower || 0) + Math.max(0, m.batteryPower || 0) - (m.pvPower || 0) - Math.max(0, -(m.batteryPower || 0));
    const gridLive = m.gridVoltage == null || m.gridVoltage >= GRID_ON_VOLTS;
    const canEstimate = m.loadPower != null && m.pvPower != null;
    m.gridPower = !gridLive ? 0 : canEstimate ? Math.max(0, Math.round(est)) : null;
    m.gridPowerEstimated = true;
  }
  m.statuses = statuses;
  return m;
}

export function buildLive({ ts, readings }) {
  return {
    time: ts,
    metrics: extractMetrics(readings),
    readings: readings
      .filter((r) => r.title && !/^(id|timestamp)$/i.test(r.title))
      .map((r) => ({ id: r.id, title: r.title.trim(), val: r.val, unit: r.unit, group: r.group })),
  };
}

// Day history: map columns once, then read every row.
export function buildDay({ titles, rows }) {
  const cols = titles.map((t) => ({ ...t, key: clean(t.title) }));
  const timeIdx = cols.findIndex((c) => /(timestamp|data ?time|^time$|date)/.test(c.key));
  const points = [];
  for (const row of rows) {
    const readings = cols.map((c, i) => ({ title: c.title, id: '', val: row[i], unit: c.unit }));
    const m = extractMetrics(readings);
    const t = timeIdx >= 0 ? String(row[timeIdx]).trim().replace(' ', 'T') : null;
    if (!t) continue;
    points.push({
      t,
      pv: m.pvPower ?? null,
      load: m.loadPower ?? null,
      grid: m.gridPower ?? null,
      soc: m.batterySoc ?? null,
      bv: m.batteryVoltage ?? null,
      bp: m.batteryPower ?? null,
      gv: m.gridVoltage ?? null,
    });
  }
  points.sort((a, b) => (a.t < b.t ? -1 : 1));
  // De-duplicate identical timestamps.
  return points.filter((p, i) => i === 0 || p.t !== points[i - 1].t);
}
