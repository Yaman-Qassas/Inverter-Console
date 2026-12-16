// Talks to the WatchPower (ShineMonitor / Eybond) cloud straight from the browser.
// The cloud allows cross-origin requests (Access-Control-Allow-Origin: *).
//
// Request signing, as the WatchPower app does it:
//   login:  sign = sha1(salt + sha1(password) + action)
//   others: sign = sha1(salt + secret + token + action)
// Only sha1(password) is ever needed, so that is all this app keeps.

import { sha1 } from './sha1.js';
import { t } from './i18n.js';
import { normalizeReadingTime } from './format.js';

export const DEFAULT_API = 'https://android.shinemonitor.com/public/';

/** A URL that, opened in a browser tab, shows whether this browser can reach the cloud. */
export function testUrl(api = DEFAULT_API) {
  return `${api}?action=queryPlants`;
}
const COMPANY_KEY = 'bnrl_frRFjEz8Mkn';
const SUFFIX =
  '&i18n=en_US&lang=en_US&source=1&_app_client_=android' +
  '&_app_id_=wifiapp.volfw.watchpower&_app_version_=1.0.6.3';

// Error codes that mean "the session is no longer valid, log in again".
const SESSION_ERRORS = new Set([0x0007, 0x0102, 0x010e]);

export class CloudError extends Error {
  constructor(message, code, kind = 'cloud') {
    super(message);
    this.code = code;
    this.kind = kind; // 'auth' | 'network' | 'cloud'
  }
}

const enc = (v) => encodeURIComponent(String(v)).replace(/%20/g, '+');

// WatchPower collector and plant metadata report timezone in seconds east of UTC.
function parseTimezoneOffset(value) {
  if (!/^-?\d+$/.test(value ?? '')) return null;
  const seconds = Number(value);
  return Math.abs(seconds) <= 14 * 3600 && seconds % 60 === 0 ? seconds : null;
}

export function hashPassword(password) {
  return sha1(password);
}

export class CloudClient {
  /**
   * @param {{username:string, pwdHash:string, api?:string, session?:{token,secret,expiresAt}}} creds
   * @param {(session)=>void} onSession called whenever a new token is issued
   */
  constructor(creds, onSession = () => {}) {
    this.username = creds.username;
    this.pwdHash = creds.pwdHash;
    this.api = creds.api || DEFAULT_API;
    this.session = creds.session && creds.session.expiresAt > Date.now() ? creds.session : null;
    this.onSession = onSession;
    this._loggingIn = null;
    this._queue = Promise.resolve(); // the datalogger handles one request at a time
  }

  /**
   * GET a signed URL. `build` makes the URL (with a fresh salt) for each attempt.
   * A timeout or network failure is retried once, except for writes.
   */
  async _get(build, { retry = true } = {}) {
    try {
      return await this._fetchOnce(build());
    } catch (err) {
      if (!retry || err.kind !== 'network' || err.code) throw err;
      return this._fetchOnce(build());
    }
  }

  async _fetchOnce(url) {
    let res;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    const host = new URL(this.api).host;
    try {
      res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    } catch (err) {
      throw new CloudError(
        err.name === 'AbortError'
          ? t("The WatchPower cloud ({host}) didn't answer in time.", { host })
          : t("Couldn't connect to the WatchPower cloud ({host}).", { host }),
        undefined,
        'network',
      );
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new CloudError(t('The WatchPower cloud returned an error (HTTP {s}).', { s: res.status }), res.status, 'network');
    try {
      return await res.json();
    } catch {
      throw new CloudError(t('The WatchPower cloud sent an unreadable answer.'), undefined, 'network');
    }
  }

  async login() {
    if (this._loggingIn) return this._loggingIn;
    this._loggingIn = (async () => {
      const action = `&action=authSource&usr=${enc(this.username)}&company-key=${COMPANY_KEY}${SUFFIX}`;
      const data = await this._get(() => {
        const salt = String(Date.now());
        return `${this.api}?sign=${sha1(salt + this.pwdHash + action)}&salt=${salt}${action}`;
      });
      if (data.err !== 0 || !data.dat?.token) {
        const msg =
          data.err === 0x0105
            ? t('No WatchPower account uses that username.')
            : data.err === 0x0010
              ? t("That password doesn't match this WatchPower account.")
              : data.err === 0x0019
                ? t('This WatchPower account is locked. Unlock it in the WatchPower app.')
                : t('WatchPower refused the sign-in ({d}).', { d: data.desc || data.err });
        throw new CloudError(msg, data.err, 'auth');
      }
      this.session = {
        token: data.dat.token,
        secret: data.dat.secret,
        // Renew five minutes before the cloud's expiry.
        expiresAt: Date.now() + (Number(data.dat.expire) || 3600) * 1000 - 5 * 60 * 1000,
      };
      this.onSession(this.session);
    })();
    try {
      await this._loggingIn;
    } finally {
      this._loggingIn = null;
    }
  }

  async _call(action, params, retried = false) {
    if (!this.session || Date.now() >= this.session.expiresAt) await this.login();
    let act = `&action=${action}`;
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) act += `&${k}=${enc(v)}`;
    act += SUFFIX;
    const { token, secret } = this.session;
    const data = await this._get(
      () => {
        const salt = String(Date.now());
        return `${this.api}?sign=${sha1(salt + secret + token + act)}&salt=${salt}&token=${enc(token)}${act}`;
      },
      { retry: action !== 'ctrlDevice' }, // never repeat a settings change by accident
    );
    if (data.err === 0) return data.dat;
    if (!retried && SESSION_ERRORS.has(data.err)) {
      this.session = null;
      return this._call(action, params, true);
    }
    throw new CloudError(data.desc ? `WatchPower: ${data.desc.replace(/^ERR_/, '').replace(/_/g, ' ').toLowerCase()}` : `Cloud error ${data.err}`, data.err);
  }

  request(action, params = {}) {
    const run = this._queue.then(() => this._call(action, params));
    this._queue = run.catch(() => {});
    return run;
  }

  // ---- high-level helpers ----

  async listDevices() {
    let devices = [];
    try {
      devices = (await this.request('webQueryDeviceEs', { page: 0, pagesize: 50 }))?.device || [];
    } catch (err) {
      if (err.kind !== 'cloud') throw err;
    }
    if (!devices.length) devices = (await this.request('queryDevices', { page: 0, pagesize: 50 }))?.device || [];
    return devices.filter((d) => d.sn != null && String(d.sn).trim()).map((d) => ({
      pn: d.pn,
      sn: String(d.sn),
      devcode: Number(d.devcode),
      devaddr: Number(d.devaddr),
      alias: d.devalias || d.alias || d.sn,
      plant: d.pname || d.plantName || null,
      plantId: d.pid || d.plantid || null,
      offsetSeconds: parseTimezoneOffset(d.timezone),
    }));
  }

  async readingTimezone(dev) {
    if (dev.offsetSeconds != null && dev.plantId) return { offsetSeconds: dev.offsetSeconds, plantId: dev.plantId };
    let plantId = dev.plantId;
    let candidates = plantId ? [plantId] : [];
    if (!plantId) {
      let plants = (await this.request('queryPlants', { page: 0, pagesize: 50 }).catch(() => null))?.plant;
      if (!plants?.length) plants = (await this.request('queryPlantsInfo').catch(() => null))?.info || [];
      const named = plants.filter((p) => p.pid && dev.plant && (p.pname || p.name) === dev.plant);
      plantId = named.length === 1 ? named[0].pid : null;
      // Check a matching plant first, but require the datalogger ID to match its record.
      candidates = [...new Set([plantId, ...plants.map((p) => p.pid)].filter(Boolean))];
    }

    if (dev.pn) {
      for (const candidate of candidates) {
        const data = await this.request('queryCollectors', { plantid: candidate, pn: dev.pn, page: 0, pagesize: 50 }).catch(() => null);
        const collector = data?.collector?.find((entry) => String(entry.pn) === String(dev.pn));
        if (!collector) continue;
        const offset = parseTimezoneOffset(collector.timezone);
        if (offset != null) return { offsetSeconds: offset, plantId: candidate };
        plantId = candidate;
        break;
      }
    }

    if (dev.offsetSeconds != null) return { offsetSeconds: dev.offsetSeconds, plantId };
    if (!plantId) return null;
    const info = await this.request('queryPlantInfo', { plantid: plantId }).catch(() => null);
    return { offsetSeconds: parseTimezoneOffset(info?.address?.timezone), plantId };
  }

  async reportsFreshReadings(dev, plantId) {
    if (!dev.pn || !dev.sn) return false;
    const data = await this.request('queryPlantDeviceStatus', { plantid: plantId, pn: dev.pn });
    const collector = data?.collector?.find((entry) => String(entry.pn) === String(dev.pn));
    const inverter = collector?.device?.find((entry) => String(entry.sn) === String(dev.sn));
    return Number(inverter?.comStatus) === 1;
  }

  static ident(dev) {
    return { pn: dev.pn, devcode: dev.devcode, devaddr: dev.devaddr, sn: dev.sn };
  }

  async lastData(dev) {
    try {
      const dat = await this.request('querySPDeviceLastData', CloudClient.ident(dev));
      const readings = [];
      for (const [group, list] of Object.entries(dat?.pars || {})) {
        if (!Array.isArray(list)) continue;
        for (const r of list) readings.push({ id: r.id || '', title: r.par || r.title || r.id, val: r.val, unit: r.unit || '', group });
      }
      if (readings.length) return { ts: normalizeReadingTime(dat.gts), readings };
    } catch (err) {
      if (err.kind !== 'cloud') throw err;
    }
    const dat = await this.request('queryDeviceLastData', CloudClient.ident(dev));
    const list = Array.isArray(dat) ? dat : dat?.data || [];
    const readings = list.map((r) => ({ id: r.id || '', title: r.title, val: r.val, unit: r.unit || '' }));
    const tsEntry = readings.find((r) => /^(timestamp|time|data ?time)$/i.test(r.title));
    return { ts: normalizeReadingTime(tsEntry?.val), readings };
  }

  async dayData(dev, date) {
    const dat = await this.request('queryDeviceDataOneDay', { ...CloudClient.ident(dev), date });
    return {
      titles: (dat?.title || []).map((t) => ({ title: t.title, unit: t.unit || '' })),
      rows: (dat?.row || []).map((r) => r.field || []),
    };
  }

  async controlFields(dev) {
    const dat = await this.request('queryDeviceCtrlField', CloudClient.ident(dev));
    return (dat?.field || []).map((f) => ({
      id: f.id,
      name: f.name,
      unit: f.unit || '',
      hint: f.hint || '',
      options: Array.isArray(f.item) && f.item.length ? f.item.map((i) => ({ key: String(i.key), label: String(i.val) })) : null,
    }));
  }

  async controlValue(dev, id) {
    const dat = await this.request('queryDeviceCtrlValue', { ...CloudClient.ident(dev), id });
    return dat?.val ?? null;
  }

  async setControl(dev, id, val) {
    await this.request('ctrlDevice', { ...CloudClient.ident(dev), id, val });
  }
}
