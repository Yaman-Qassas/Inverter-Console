// Keep each login in its own storage entry. A background token refresh must
// never re-add a removed login or change the inverter selected in another tab.
import { DEFAULT_API } from './cloud.js';

const PREFIX = 'wpc.account.';
const ACTIVE = 'wpc.active';
const MODE = 'wpc.mode';
const memory = new Map();

function storage(name) {
  try {
    const s = window[name];
    s.setItem('__wpc', '1');
    s.removeItem('__wpc');
    return s;
  } catch {
    return null;
  }
}
const local = storage('localStorage');
const tab = storage('sessionStorage');
export const canRemember = Boolean(local);
export const wantsDemo = () => local?.getItem(MODE) === 'demo';
export function setDemo(on) {
  if (on) local?.setItem(MODE, 'demo');
  else local?.removeItem(MODE);
}

function read(storage, key) {
  try {
    return JSON.parse(storage?.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function write(account) {
  const storage = account.remembered ? local : tab;
  if (storage) storage.setItem(PREFIX + account.id, JSON.stringify(account));
  else memory.set(account.id, account);
}

export function accounts() {
  const all = [...memory.values()];
  for (const storage of [local, tab]) {
    if (!storage) continue;
    for (const key of Object.keys(storage)) {
      if (!key.startsWith(PREFIX)) continue;
      const a = read(storage, key);
      if (a?.username && key === PREFIX + a.id && (a.provider === 'sboost' ? a.session?.token : a.pwdHash)) {
        all.push({ ...a, remembered: storage === local });
      }
    }
  }
  return all;
}

export function selectedAccount(id) {
  const all = accounts();
  const find = (key) => all.find((a) => a.id === key);
  return id ? find(id) : find(tab?.getItem(ACTIVE)) || find(local?.getItem(ACTIVE)) || all[0];
}

export function forgetAccount(id) {
  for (const storage of [local, tab]) {
    storage?.removeItem(PREFIX + id);
    if (storage?.getItem(ACTIVE) === id) storage.removeItem(ACTIVE);
  }
  memory.delete(id);
}

export function saveSession(account, session) {
  const saved = selectedAccount(account.id);
  if (saved && saved.session?.token === account.session?.token) write({ ...saved, session });
  account.session = session;
}

// Device-specific preferences follow the same lifetime as their login.
export function saveDevicePrefs(account, sn, prefs) {
  const saved = selectedAccount(account.id);
  if (saved) write({ ...saved, preferences: { ...saved.preferences, [sn]: prefs } });
}

export function selectDevice(account, devices, sn) {
  const saved = selectedAccount(account.id);
  if (!saved) return;
  const list = devices.map(({ sn, alias, plant }) => ({ sn, alias, plant }));
  if (saved.legacy && sn) {
    const prefs = read(local, 'wpc.prefs');
    saved.preferences = Object.fromEntries(devices.map((device) => [device.sn, {
      batteryKwh: device.sn === sn ? prefs?.batteryKwh : null,
      batteryReserve: device.sn === sn ? prefs?.batteryReserve : null,
      correction: prefs?.readingCorrections?.[device.sn],
    }]));
    delete saved.legacy;
  }
  account.preferences = saved.preferences;
  write({ ...saved, devices: list, sn });
  tab?.setItem(ACTIVE, account.id);
  if (saved.remembered) local?.setItem(ACTIVE, account.id);
  setDemo(false);
}

// Only replace credentials once the new login and device discovery succeeded.
export function saveLogin(account) {
  const old = accounts().find((a) => a.provider === account.provider && a.username === account.username && a.api === account.api);
  account.id = old?.id || Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, '0')).join('');
  account.sn = old?.sn ?? account.sn;
  account.preferences = old?.preferences || {};
  if (old?.legacy) account.legacy = true;
  write(account);
  if (old && old.remembered !== account.remembered) {
    (old.remembered ? local : tab)?.removeItem(PREFIX + old.id);
    if (old.remembered && local.getItem(ACTIVE) === old.id) local.removeItem(ACTIVE);
  }
}

// Migrate in place, keeping a tab-only login out of persistent storage.
for (const storage of [local, tab]) {
  const old = read(storage, 'wpc.account');
  if (old?.username && old.pwdHash) {
    saveLogin({ ...old, provider: 'watchpower', api: old.api || DEFAULT_API,
      remembered: storage === local, devices: [], sn: local?.getItem('wpc.sn'), legacy: true });
    storage.removeItem('wpc.account');
    local?.removeItem('wpc.sn');
  }
}
