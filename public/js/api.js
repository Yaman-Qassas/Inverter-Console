import { selectedAccount, saveLogin, saveSession, canRemember } from './accounts.js';
import { SBoostClient, REGIONS } from './sboost.js';
import { CloudClient, CloudError, DEFAULT_API, hashPassword, testUrl } from './cloud.js';
import { buildLive, buildDay } from './normalize.js';
import { DemoApi } from './demo.js';
import { t } from './i18n.js';

export { CloudError };

class CloudApi {
  mode = 'live';
  constructor(account) {
    this.account = account;
    this.readOnly = account.provider === 'sboost';
    const Client = this.readOnly ? SBoostClient : CloudClient;
    this.client = new Client(account, (session) => {
      if (account.id) saveSession(account, session);
      else account.session = session;
    });
    this.cache = new Map();
  }
  close() {
    this.client.close?.();
  }
  get username() {
    return this.account.username;
  }
  async _cached(key, ttl, fn) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    const value = fn();
    this.cache.set(key, { at: Date.now(), value });
    try {
      return await value;
    } catch (err) {
      if (this.cache.get(key)?.value === value) this.cache.delete(key);
      throw err;
    }
  }
  async devices() {
    return this._cached('devices', 10 * 60_000, () => this.client.listDevices());
  }
  async _device(sn) {
    const list = await this.devices();
    const device = list.find((d) => d.sn === sn);
    if (!device) throw new CloudError(t('Inverter unavailable. Choose another inverter or try again.'));
    return device;
  }
  async live(sn) {
    const dev = await this._device(sn);
    const data = await this._cached(`live:${dev.sn}`, 20_000, async () =>
      this.readOnly ? this.client.liveData(dev) : buildLive(await this.client.lastData(dev)),
    );
    return { device: dev, ...data };
  }
  async readingTimezone(sn) {
    if (this.readOnly) return null;
    const dev = await this._device(sn);
    return this._cached(`timezone:${dev.pn || dev.sn}`, 30 * 60_000, () => this.client.readingTimezone(dev));
  }
  async reportsFreshReadings(sn, plantId) {
    return this.client.reportsFreshReadings(await this._device(sn), plantId);
  }
  async day(sn, date, detail = 'full') {
    const dev = await this._device(sn);
    const past = date < localDate();
    const key = `day:${dev.sn}:${date}`;
    const cacheKey = this.readOnly ? key + ':' + detail : key;
    const points = await this._cached(cacheKey, past ? 6 * 3600_000 : 60_000, async () =>
      this.readOnly ? this.client.dayPoints(dev, date, detail) : buildDay(await this.client.dayData(dev, date)),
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
export async function signIn({ username, password, remember, api = '', provider = 'watchpower', region }) {
  const account = {
    provider, username: username.trim(), session: null, remembered: Boolean(remember && canRemember),
    api: provider === 'sboost' ? REGIONS[region] : api.trim() || DEFAULT_API,
  };
  if (provider === 'watchpower') account.pwdHash = hashPassword(password);
  const cloud = new CloudApi(account);
  await cloud.client.login(password);
  const devices = await cloud.devices();
  if (!devices.length) throw new CloudError(t('No inverters found on this account.'));
  saveLogin(account);
  return cloud;
}

export function resume(id) {
  const account = selectedAccount(id);
  return account ? new CloudApi(account) : null;
}

export function demo() {
  return new DemoApi();
}

export { DEFAULT_API, testUrl };
