// A believable 48 V Voltronic hybrid inverter, simulated in the browser.
// Used when no server is running or no WatchPower login is configured.

import { ymd } from './format.js';

const DEVICE = { pn: 'W0000000000000', sn: 'DEMO48V5K00001', devcode: 2477, devaddr: 1, alias: 'Home inverter (demo)', plant: 'Demo home' };
const BATTERY_WH = 10240; // 16S LiFePO4, 200 Ah
const ARRAY_W = 5200;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seedOf = (date) => Number(date.replace(/-/g, ''));

const opt = (pairs) => pairs.map(([key, label]) => ({ key: String(key), label }));
const volts = (from, to, step) => {
  const out = [];
  for (let v = from; v <= to + 1e-9; v += step) out.push([v.toFixed(1), `${v.toFixed(1)}V`]);
  return opt(out);
};
const FIELDS = [
  { id: 'los_output_source_priority', name: 'Output Source Priority', options: opt([[0, 'Utility first'], [1, 'Solar first'], [2, 'SBU priority']]) },
  { id: 'bat_charger_source_priority', name: 'Charger Source Priority', options: opt([[0, 'Utility first'], [1, 'Solar first'], [2, 'Solar and utility'], [3, 'Only solar']]) },
  { id: 'bat_max_total_charge_current', name: 'Max Total Charge Current', options: opt([10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((a) => [a, `${a}A`])) },
  { id: 'bat_max_utility_charge_current', name: 'Max Utility Charge Current', options: opt([2, 10, 20, 30, 40, 50, 60].map((a) => [a, `${a}A`])) },
  { id: 'bat_battery_type', name: 'Battery Type', options: opt([[0, 'AGM'], [1, 'Flooded'], [2, 'User'], [3, 'Lithium']]) },
  { id: 'bat_bulk_charging_voltage', name: 'Bulk Charging Voltage', options: volts(48, 58.4, 0.1) },
  { id: 'bat_floating_charging_voltage', name: 'Floating Charging Voltage', options: volts(48, 58.4, 0.1) },
  { id: 'bat_low_battery_cut_off_voltage', name: 'Low Battery Cut-off Voltage', options: volts(40, 48, 0.1) },
  { id: 'bat_comeback_utility', name: 'Comeback utility mode voltage point (SBU priority)', options: volts(44, 51, 1) },
  { id: 'bat_comeback_battery', name: 'Comeback battery mode voltage point (SBU priority)', options: volts(48, 58, 1) },
  { id: 'bat_battery_equalization', name: 'Battery Equalization', options: opt([[0, 'Disable'], [1, 'Enable']]) },
  { id: 'grd_ac_input_range', name: 'AC Input Range', options: opt([[0, 'Appliance'], [1, 'UPS']]) },
  { id: 'los_output_voltage', name: 'Output Voltage', options: opt([[220, '220V'], [230, '230V'], [240, '240V']]) },
  { id: 'los_output_frequency', name: 'Output Frequency', options: opt([[0, '50Hz'], [1, '60Hz']]) },
  { id: 'los_overload_auto_restart', name: 'Overload Auto Restart', options: opt([[0, 'Disable'], [1, 'Enable']]) },
  { id: 'los_transfer_to_bypass_overload', name: 'Transfer To Bypass Overload', options: opt([[0, 'Disable'], [1, 'Enable']]) },
  { id: 'cts_over_temperature_auto_restart', name: 'Over Temperature Auto Restart', options: opt([[0, 'Disable'], [1, 'Enable']]) },
  { id: 'cts_buzzer_alarm', name: 'Buzzer Alarm', options: opt([[0, 'Disable'], [1, 'Enable']]) },
  { id: 'cts_beeps_while_primary_source_interupt', name: 'Beeps While Primary Source Interrupt', options: opt([[0, 'Disable'], [1, 'Enable']]) },
  { id: 'cts_lcd_backlight', name: 'LCD Backlight', options: opt([[0, 'Disable'], [1, 'Enable']]) },
  { id: 'cts_power_saving_mode', name: 'Power Saving Mode', options: opt([[0, 'Disable'], [1, 'Enable']]) },
  { id: 'cts_record_fault_code', name: 'Record Fault Code', options: opt([[0, 'Disable'], [1, 'Enable']]) },
  { id: 'cts_restore_defaults', name: 'Restore Defaults', options: opt([[1, 'Restore now']]) },
  { id: 'pvs_clear_all_generation', name: 'Clear All Historical Power Generation', options: opt([[1, 'Clear now']]) },
].map((f) => ({ unit: '', hint: '', ...f }));

const STORE_KEY = 'wpc.demo.settings';
const DEFAULTS = {
  los_output_source_priority: '2',
  bat_charger_source_priority: '1',
  bat_max_total_charge_current: '60',
  bat_max_utility_charge_current: '30',
  bat_battery_type: '2',
  bat_bulk_charging_voltage: '56.4',
  bat_floating_charging_voltage: '54.0',
  bat_low_battery_cut_off_voltage: '46.0',
  bat_comeback_utility: '48.0',
  bat_comeback_battery: '54.0',
  bat_battery_equalization: '0',
  grd_ac_input_range: '0',
  los_output_voltage: '240',
  los_output_frequency: '0',
  los_overload_auto_restart: '1',
  los_transfer_to_bypass_overload: '1',
  cts_over_temperature_auto_restart: '1',
  cts_buzzer_alarm: '1',
  cts_beeps_while_primary_source_interupt: '0',
  cts_lcd_backlight: '1',
  cts_power_saving_mode: '0',
  cts_record_fault_code: '1',
  cts_restore_defaults: null,
  pvs_clear_all_generation: null,
};

function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

const label = (id, key) => FIELDS.find((f) => f.id === id)?.options?.find((o) => o.key === String(key))?.label ?? key;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- physics-ish day model ----
function solarAt(hour, r, cloud) {
  const rise = 6.55, set = 16.95; // Kuwait, December
  if (hour <= rise || hour >= set) return 0;
  const x = (hour - rise) / (set - rise);
  const clear = Math.pow(Math.sin(Math.PI * x), 1.35) * ARRAY_W * 0.86;
  return Math.max(0, clear * (1 - cloud(hour)) * (0.97 + r() * 0.05));
}
function loadAt(hour, r) {
  let w = 320 + r() * 60; // fridge, router, standby
  if (hour >= 6.3 && hour < 8.2) w += 500 + r() * 900; // morning: kettle, water heater
  if (hour >= 8.2 && hour < 15) w += 250 + r() * 300;
  if (hour >= 12 && hour < 13.2) w += 700 * r(); // lunch
  if (hour >= 17 && hour < 23.5) w += 750 + r() * 650; // evening lights, TV, cooking
  if (hour >= 18.5 && hour < 19.5) w += 900 * r();
  if (r() < 0.05) w += 1400 + r() * 900; // washing machine / microwave bursts
  return w;
}

function simulateDay(date, settings, untilHour = 24) {
  const r = rng(seedOf(date));
  const cloudy = r() < 0.25;
  const cloudCenter = 9 + r() * 6;
  const cloud = (h) => (cloudy ? 0.55 * Math.exp(-((h - cloudCenter) ** 2) / 2.5) * (0.6 + 0.4 * Math.sin(h * 7)) : 0.02);
  const outPri = settings.los_output_source_priority;
  const chgPri = settings.bat_charger_source_priority;
  const maxChargeW = Number(settings.bat_max_total_charge_current) * 52;
  const utilChargeW = Number(settings.bat_max_utility_charge_current) * 52;
  const cutoffSoc = 20, resumeSoc = 45;
  let soc = 48 + r() * 14;
  let onGrid = false;
  // 0 to 3 grid outages a day, typical of scheduled load-shedding.
  const roll = r();
  const outages = Array.from({ length: roll < 0.2 ? 0 : roll < 0.55 ? 1 : roll < 0.85 ? 2 : 3 }, (_, i) => ({
    from: 2 + i * 7 + r() * 5,
    len: 0.4 + r() * 1.8,
  }));
  const points = [];
  for (let m = 0; m < 24 * 60; m += 5) {
    const h = m / 60;
    if (h > untilHour) break;
    const pv = solarAt(h, r, cloud);
    const load = loadAt(h, r);
    const gridUp = !outages.some((o) => h >= o.from && h < o.from + o.len);
    let grid = 0, batt = 0;
    if (outPri === '0' && gridUp) {
      grid = load; // utility first
    } else if (outPri === '1' && gridUp) {
      const deficit = load - pv;
      grid = Math.max(0, deficit);
    } else {
      // SBU: battery covers the gap until it hits cut-off, then grid.
      if (soc <= cutoffSoc) onGrid = true;
      if (soc >= resumeSoc) onGrid = false;
      const deficit = load - pv;
      if (deficit > 0) {
        if (onGrid && gridUp) grid = deficit;
        else batt = -deficit;
      }
    }
    if (!gridUp) grid = 0;
    let charge = Math.max(0, pv - Math.max(0, load - grid));
    if (batt < 0) charge = 0;
    if (gridUp && (chgPri === '0' || chgPri === '2') && soc < 100 && (onGrid || outPri === '0')) {
      const extra = Math.min(utilChargeW, Math.max(0, maxChargeW - charge));
      charge += extra;
      grid += extra;
    }
    charge = Math.min(charge, maxChargeW, soc >= 99.5 ? 40 : Infinity);
    if (charge > 0) batt = charge;
    if (batt < 0 && !gridUp && soc <= 2) batt = 0;
    const pvUsed = Math.min(pv, Math.max(0, load - grid) + Math.max(0, batt));
    soc = Math.min(100, Math.max(0, soc + ((batt * (batt > 0 ? 0.96 : 1.04)) / BATTERY_WH) * (5 / 60) * 100));
    const bv = 49.4 + soc * 0.038 + (batt / 52) * 0.012 + (r() - 0.5) * 0.06;
    points.push({
      t: `${date}T${String(Math.floor(h)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`,
      pv: Math.round(pvUsed),
      load: Math.round(load),
      grid: Math.round(grid),
      soc: Math.round(soc),
      bv: +bv.toFixed(1),
      bp: Math.round(batt),
      gv: gridUp ? +(239 + (r() - 0.5) * 6).toFixed(1) : 0,
      pvV: pv > 0 ? +(310 + r() * 40).toFixed(1) : +(r() * 5).toFixed(1),
      gridUp,
    });
  }
  return points;
}

export class DemoApi {
  mode = 'demo';
  settingsState = loadSettings();

  _save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.settingsState));
    } catch {
      /* storage unavailable */
    }
  }
  async devices() {
    return [DEVICE];
  }
  async live() {
    await wait(250);
    const now = new Date();
    const date = ymd(now);
    const hour = now.getHours() + now.getMinutes() / 60;
    const pts = simulateDay(date, this.settingsState, hour);
    const p = pts[pts.length - 1];
    const r = rng(Math.floor(Date.now() / 30000));
    const jitter = (v, f = 0.03) => Math.round(v * (1 + (r() - 0.5) * f));
    const load = jitter(p.load);
    const pv = jitter(p.pv);
    const bp = p.bp;
    const chargeA = bp > 0 ? +(bp / p.bv).toFixed(0) : 0;
    const dischargeA = bp < 0 ? +(-bp / p.bv).toFixed(0) : 0;
    const s = this.settingsState;
    const mode = !p.gridUp ? 'Battery Mode' : p.grid > 0 ? 'Line Mode' : 'Battery Mode';
    const metrics = {
      mode,
      gridVoltage: p.gv,
      gridFrequency: p.gridUp ? 50.0 : 0,
      pvVoltage: p.pvV,
      pvCurrent: p.pvV > 50 ? +(pv / p.pvV).toFixed(1) : 0,
      pvPower: pv,
      batteryVoltage: p.bv,
      batterySoc: p.soc,
      chargeCurrent: chargeA,
      dischargeCurrent: dischargeA,
      batteryPower: bp,
      outputVoltage: Number(s.los_output_voltage) || 240,
      outputFrequency: s.los_output_frequency === '1' ? 60 : 50,
      loadPower: load,
      loadApparent: Math.round(load * 1.14),
      loadPercent: Math.round((load * 1.14 * 100) / 5000),
      gridPower: p.grid,
      gridPowerEstimated: true,
      temperature: 38 + Math.round((load + pv) / 400),
      statuses: {
        pv: pv > 30 ? 'PV charging' : 'PV undervoltage',
        battery: bp > 20 ? 'Charging' : bp < -20 ? 'Discharging' : 'Idle',
        mains: p.gridUp ? (p.grid > 0 ? 'Mains supplying load' : 'Mains normal') : 'Mains lost',
        load: 'Load on (normal)',
      },
    };
    const R = (title, val, unit = '') => ({ id: '', title, val: String(val), unit });
    const readings = [
      R('Working State', mode),
      R('AC Input Voltage', metrics.gridVoltage, 'V'),
      R('AC Input Frequency', metrics.gridFrequency.toFixed(1), 'Hz'),
      R('PV Input Voltage', metrics.pvVoltage, 'V'),
      R('PV Input Current', metrics.pvCurrent, 'A'),
      R('PV Input Power', pv, 'W'),
      R('Battery Voltage', p.bv, 'V'),
      R('Battery Capacity', p.soc, '%'),
      R('Battery Charging Current', chargeA, 'A'),
      R('Battery Discharge Current', dischargeA, 'A'),
      R('AC Output Voltage', metrics.outputVoltage.toFixed(1), 'V'),
      R('AC Output Frequency', metrics.outputFrequency.toFixed(1), 'Hz'),
      R('AC Output Apparent Power', metrics.loadApparent, 'VA'),
      R('AC Output Active Power', load, 'W'),
      R('Output Load Percent', metrics.loadPercent, '%'),
      R('Inverter Heat Sink Temperature', metrics.temperature, '°C'),
      R('Bus Voltage', 392, 'V'),
      R('Battery Status', metrics.statuses.battery),
      R('PV Status', metrics.statuses.pv),
      R('Mains Status', metrics.statuses.mains),
      R('Load Status', metrics.statuses.load),
      R('Machine Type', 'Off-grid hybrid inverter'),
      R('Main CPU Version', '00072.70'),
      R('Secondary CPU Version', '00043.04'),
      R('Rated Battery Voltage', '48.0', 'V'),
      R('Nominal Output Active Power', 5000, 'W'),
      R('Nominal Output Apparent Power', 5000, 'VA'),
      R('Nominal AC Voltage', 230, 'V'),
      ...FIELDS.filter((f) => s[f.id] !== null).map((f) => R(f.name, label(f.id, s[f.id]))),
    ];
    const t = new Date(now.getTime() - ((now.getMinutes() % 5) * 60 + now.getSeconds()) * 1000);
    return { device: DEVICE, time: `${ymd(t)}T${t.toTimeString().slice(0, 8)}`, metrics, readings };
  }
  async day(_sn, date) {
    await wait(300);
    const today = ymd(new Date());
    if (date > today) return { date, points: [] };
    const now = new Date();
    const until = date === today ? now.getHours() + now.getMinutes() / 60 : 24;
    return { date, points: simulateDay(date, DEFAULTS, until).map(({ pvV, gridUp, ...p }) => p) };
  }
  async settings() {
    await wait(350);
    return { fields: FIELDS, readOnly: false };
  }
  async settingValue(_sn, id) {
    await wait(500 + Math.random() * 500);
    return this.settingsState[id] ?? null;
  }
  async setSetting(_sn, id, val) {
    await wait(1200);
    if (id === 'cts_restore_defaults') {
      this.settingsState = { ...DEFAULTS };
    } else if (id !== 'pvs_clear_all_generation') {
      this.settingsState[id] = String(val);
    }
    this._save();
    return { ok: true, id, val: String(val), readBack: this.settingsState[id] ?? String(val) };
  }
}
