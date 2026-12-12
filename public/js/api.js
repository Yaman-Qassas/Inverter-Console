// The data layer the dashboard uses. Two interchangeable back ends:
// CloudApi (your inverter, via the WatchPower cloud) and DemoApi (simulated).

import { CloudClient, CloudError, DEFAULT_API, hashPassword, testUrl } from './cloud.js';
import { buildLive, buildDay } from './normalize.js';
import { DemoApi } from './demo.js';
import { t } from './i18n.js';

export { CloudError };

const KEY = 'wpc.account';
const MODE_KEY = 'wpc.mode';

function storage(kind) {
  try {
    const s = kind === 'local' ? window.localStorage : window.sessionStorage;
    const probe = '__wpc';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}
const local = storage('local');
const session = storage('session');

function read(s) {
  try {
    const v = JSON.parse(s?.getItem(KEY) || 'null');
    return v && v.username && v.pwdHash ? v : null;
  } catch {
    return null;
  }
}

/** The saved account, if any: { username, pwdHash, api, session, remembered } */
export function savedAccount() {
  const remembered = read(local);
  if (remembered) return { ...remembered, remembered: true };
  const tab = read(session);
  return tab ? { ...tab, remembered: false } : null;
}

function persist(account) {
  const { remembered, ...data } = account;
  (remembered ? local : session)?.setItem(KEY, JSON.stringify(data));
  (remembered ? session : local)?.removeItem(KEY);
}

export function forgetAccount() {
  local?.removeItem(KEY);
  session?.removeItem(KEY);
  local?.removeItem(MODE_KEY);
}

export function wantsDemo() {
  return local?.getItem(MODE_KEY) === 'demo';
}
export function setDemo(on) {
  if (on) local?.setItem(MODE_KEY, 'demo');
  else local?.removeItem(MODE_KEY);
}

export const canRemember = Boolean(local);

class CloudApi {
  mode = 'live';
  constructor(account) {
    this.account = account;
    this.client = new CloudClient(account, (s) => {
      this.account.session = s;
      persist(this.account);
    });
    this.cache = new Map();
  }
  get username() {
    return this.account.username;
  }
  async _cached(key, ttl, fn) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    const value = await fn();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }
  async devices() {
    return this._cached('devices', 10 * 60_000, () => this.client.listDevices());
  }
  async _device(sn) {
    const list = await this.devices();
    if (!list.length) throw new CloudError(t('No inverter is registered on this WatchPower account. Add it in the WatchPower app first.'));
    return list.find((d) => d.sn === sn) || list[0];
  }
  async live(sn) {
    const dev = await this._device(sn);
    const data = await this._cached(`live:${dev.sn}`, 20_000, async () => buildLive(await this.client.lastData(dev)));
    return { device: dev, ...data };
  }
  async readingTimezone(sn) {
    const dev = await this._device(sn);
    return this._cached(`timezone:${dev.pn || dev.sn}`, 30 * 60_000, () => this.client.readingTimezone(dev));
  }
  async reportsFreshReadings(sn, plantId) {
    return this.client.reportsFreshReadings(await this._device(sn), plantId);
  }
  async day(sn, date) {
    const dev = await this._device(sn);
    const past = date < localDate();
    const points = await this._cached(`day:${dev.sn}:${date}`, past ? 6 * 3600_000 : 60_000, async () =>
      buildDay(await this.client.dayData(dev, date)),
    );
    return { date, points };
  }
  async settings(sn) {
    const dev = await this._device(sn);
    const fields = await this._cached(`fields:${dev.sn}`, 30 * 60_000, () => this.client.controlFields(dev));
    return { fields };
  }
  async settingValue(sn, id) {
    return this.client.controlValue(await this._device(sn), id);
  }
  async setSetting(sn, id, val) {
    const dev = await this._device(sn);
    const { fields } = await this.settings(sn);
    const field = fields.find((f) => f.id === id);
    if (!field) throw new CloudError(t('This inverter does not offer that setting.'));
    if (field.options && !field.options.some((o) => o.key === String(val))) {
      throw new CloudError(t('"{v}" is not an allowed value for {name}.', { v: val, name: field.name }));
    }
    await this.client.setControl(dev, id, String(val));
    this.cache.delete(`live:${dev.sn}`);
    let readBack = null;
    try {
      await new Promise((r) => setTimeout(r, 1500));
      readBack = await this.client.controlValue(dev, id);
    } catch {
      /* the datalogger is often busy right after a write */
    }
    return { ok: true, id, val: String(val), readBack };
  }
}

function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Signs in and returns a ready API. Throws CloudError with a readable message. */
export async function signIn({ username, password, remember, api }) {
  const account = {
    username: username.trim(),
    pwdHash: hashPassword(password),
    api: (api || '').trim() || DEFAULT_API,
    session: null,
    remembered: Boolean(remember && local),
  };
  const cloud = new CloudApi(account);
  await cloud.client.login(); // verifies the credentials (and persists the session)
  persist(account);
  setDemo(false);
  return cloud;
}

/** Restores the saved account without contacting the cloud. */
export function resume() {
  const acc = savedAccount();
  return acc ? new CloudApi(acc) : null;
}

export function demo() {
  return new DemoApi();
}

export { DEFAULT_API, testUrl };
