// Read-only adapter for the CHISAGE S-Boost web portal (chisagesbt.com).
// Its public OEM configuration names the s-boost source and these two regions.
import { CloudError } from './cloud.js';
import { normalizeReadingTime, isNum, ymd } from './format.js';
import { t } from './i18n.js';

export const REGIONS = { Asia: 'https://pv.inteless.com', Europe: 'https://euapi.inteless.com' };

function number(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  return isNum(Number(value)) ? Number(value) : null;
}

function segment(value) {
  if (value == null || !String(value).trim() || /^\.{1,2}$/.test(value)) throw new CloudError(t('Invalid S-Boost device identifier.'));
  return encodeURIComponent(value);
}

export class SBoostClient {
  constructor(account, onSession = () => {}) {
    if (!Object.values(REGIONS).includes(account.api)) throw new CloudError(t('Select an S-Boost region.'));
    this.origin = account.api;
    this.username = account.username;
    this.session = account.session;
    this.onSession = onSession;
    this.controller = new AbortController();
  }

  close() {
    this.controller.abort();
  }

  async request(path, { body, token } = {}) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const { signal } = this.controller;
    if (signal.aborted) throw signal.reason;
    signal.addEventListener('abort', abort);
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(this.origin + path, {
        method: body ? 'POST' : 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
        headers: body ? { 'Content-Type': 'application/json' } : { Authorization: 'Bearer ' + token },
        body: body ? JSON.stringify(body) : undefined, signal: controller.signal,
      });
      if (res.status === 401) throw new CloudError(t('Sign in to S-Boost again.'), 401, 'auth');
      if (!res.ok) throw new CloudError(t('S-Boost returned an error ({code}).', { code: res.status }), res.status);
      const response = await res.json();
      if (response.code !== 0) {
        if (body) throw new CloudError(t('Check your S-Boost login and region.'), response.code, 'auth');
        throw new CloudError(t('S-Boost returned an error ({code}).', { code: response.code }), response.code);
      }
      return response.data;
    } catch (err) {
      if (err instanceof CloudError) throw err;
      throw new CloudError(t('Could not connect to S-Boost. Check your connection and region.'), null, 'network');
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }

  async login(password) {
    const body = password
      ? { username: this.username, password, grant_type: 'password', client_id: 'csp-web', source: 's-boost' }
      : { grant_type: 'refresh_token', refresh_token: this.session?.refreshToken, appRefresh: false };
    if (!password && !body.refresh_token) throw new CloudError(t('Sign in to S-Boost again.'), 401, 'auth');
    const data = await this.request('/oauth/token', { body });
    if (!data?.access_token) throw new CloudError(t('Check your S-Boost login and region.'), 401, 'auth');
    this.session = {
      token: data.access_token, refreshToken: data.refresh_token || body.refresh_token,
      expiresAt: data.expires_in ? Date.now() + Number(data.expires_in) * 1000 - 30000 : null,
    };
    this.onSession(this.session);
  }

  async get(path, params) {
    const url = '/api/v1/' + path + (params ? '?' + new URLSearchParams(params) : '');
    const session = this.session;
    if (session && (!session.expiresAt || Date.now() < session.expiresAt)) {
      try {
        return await this.request(url, { token: session.token });
      } catch (err) {
        if (err.code !== 401) throw err;
      }
    }
    // Parallel readings can all encounter the same expired token.
    if (this.session === session) {
      this.renewing ??= this.login().finally(() => { this.renewing = null; });
      await this.renewing;
    }
    return this.request(url, { token: this.session.token });
  }

  async list(path, params) {
    const all = [];
    for (let page = 1; ; page++) {
      const data = await this.get(path, { ...params, page, limit: 10 });
      if (!Array.isArray(data?.infos)) throw new CloudError(t('Could not read the S-Boost device list.'));
      all.push(...data.infos);
      if (!data.infos.length || all.length >= (data.total ?? 0)) return all;
    }
  }

  async listDevices() {
    const plants = await this.list('plants', { name: '', status: '', type: -1, sortCol: 'createAt', order: 2, countryCode: '' });
    const devices = new Map();
    for (const plant of plants) {
      const list = await this.list('plant/' + segment(plant.id) + '/inverters', { stationId: plant.id, type: -2, status: -1, sn: '' });
      for (const d of list) {
        if (!d.sn) continue;
        const sn = String(d.sn);
        devices.set(sn, { sn, alias: d.alias || d.name || plant.name || sn, plant: plant.name, plantId: plant.id });
      }
    }
    return [...devices.values()];
  }

  async liveData(device) {
    const sn = segment(device.sn);
    // The portal may reject one channel on models without that sensor.
    const results = await Promise.allSettled([
      this.get('inverter/' + sn + '/realtime/input'),
      this.get('inverter/grid/' + sn + '/realtime', { sn: device.sn }),
      this.get('inverter/load/' + sn + '/realtime', { sn: device.sn }),
      this.get('inverter/battery/' + sn + '/realtime', { sn: device.sn, lan: 'en' }),
    ]);
    const failures = results.filter((r) => r.status === 'rejected');
    const auth = failures.find((r) => r.reason.kind === 'auth');
    if (auth) throw auth.reason;
    if (failures.length === results.length) throw failures[0].reason;
    const live = sboostLive(...results.map((r) => r.value || {}));
    return { ...live, partial: failures.length > 0 };
  }

  async dayPoints(device, date, detail) {
    const sn = segment(device.sn);
    const series = [
      ['pv', 'inverter/' + sn + '/output/day', 'ppv'],
      ['load', 'inverter/load/' + sn + '/day', 'pac'],
      ['grid', 'inverter/grid/' + sn + '/day', 'pac'],
      ['soc', 'inverter/battery/' + sn + '/day', 'soc'],
      ['bv', 'inverter/battery/' + sn + '/day', 'v_bms'],
      ['bp', 'inverter/battery/' + sn + '/day', 'p_bms'],
      ['gv', 'equip/chart/' + sn + '/day', 'v_r,v_s,v_t'],
    ];
    const points = new Map();
    // Some models omit whole series. Never substitute a zero for missing data.
    let failure;
    for (const [key, path, column] of series) {
      if (detail === 'outages' && key !== 'gv') continue;
      if (detail === 'summary' && !['pv', 'grid', 'gv'].includes(key)) continue;
      const params = { date, lan: 'en', column };
      if (key === 'gv') Object.assign(params, { module: 'Grid', sn: device.sn });
      try {
        const data = await this.get(path, params);
        addSeries(points, date, key, data?.infos || []);
      } catch (err) {
        if (!(err instanceof CloudError) || err.kind !== 'cloud' || err.code === 429) throw err;
        failure = err;
      }
    }
    if (!points.size && failure) throw failure;
    return [...points.values()].sort((a, b) => a.t.localeCompare(b.t));
  }
}

export function sboostLive(pv, grid, load, battery) {
  const firstString = pv.pvIV?.[0];
  const bp = number(battery.power);
  const current = number(battery.current);
  const gp = number(grid.pac);
  // Status 1 means buying/charging and 2 means selling/discharging.
  const signed = (value, status) => value == null ? null
    : Number(status) === 2 ? -Math.abs(value) : Number(status) === 1 ? Math.abs(value) : value;
  const amps = signed(current, battery.status);
  const metrics = {
    pvPower: number(pv.pac), pvVoltage: number(firstString?.vpv), pvCurrent: number(firstString?.ipv),
    gridPower: signed(gp, grid.status), gridVoltage: number(grid.vip?.[0]?.volt), gridFrequency: number(grid.fac),
    loadPower: number(load.totalPower), outputVoltage: number(load.vip?.[0]?.volt), outputFrequency: number(load.loadFac),
    batteryPower: signed(bp, battery.status), batteryVoltage: number(battery.voltage), batterySoc: number(battery.soc),
    chargeCurrent: amps == null ? null : Math.max(0, amps), dischargeCurrent: amps == null ? null : Math.max(0, -amps),
  };
  if (!Object.values(metrics).some(isNum)) throw new CloudError(t('No S-Boost readings available.'));
  const readings = [];
  for (const [group, data] of Object.entries({ Solar: pv, Grid: grid, Home: load, Battery: battery })) {
    for (const [key, val] of Object.entries(data)) {
      if (typeof val === 'number' || typeof val === 'string') readings.push({ title: group + ' · ' + key, val, unit: '' });
    }
  }
  const time = normalizeReadingTime(pv.time ?? load.time ?? grid.time ?? battery.time);
  return { metrics, readings, time: time && isNum(Date.parse(time)) ? time : null };
}

// Join records by wall time, not by array index. The dashboard totals grid
// imports only. A negative reading is export, not negative consumption.
export function addSeries(points, date, key, infos) {
  for (const series of infos) {
    for (const record of series.records || []) {
      let time = normalizeReadingTime(record.time);
      if (/^\d\d:\d\d/.test(time)) time = date + 'T' + time;
      if (!time || !isNum(Date.parse(time))) continue;
      if (/(Z|[+-]\d\d:?\d\d)$/.test(time)) {
        const d = new Date(time);
        time = ymd(d) + 'T' + d.toTimeString().slice(0, 8);
      }
      if (!time.startsWith(date + 'T')) continue;
      const stamp = time.length === 16 ? time + ':00' : time.slice(0, 19);
      const value = number(record.value);
      if (value == null) continue;
      const point = points.get(stamp) || { t: stamp, pv: null, load: null, grid: null, soc: null, bv: null, bp: null, gv: null };
      const v = /^kw$/i.test(series.unit) ? value * 1000 : value;
      if (key === 'pv') point.pv = (point.pv ?? 0) + v;
      else if (key === 'grid') point.grid = Math.max(0, v);
      else if (point[key] == null) point[key] = v;
      points.set(stamp, point);
    }
  }
}
