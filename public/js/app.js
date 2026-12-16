import { signIn, resume, demo, DEFAULT_API, testUrl } from './api.js';
import { accounts, forgetAccount, wantsDemo, setDemo, canRemember, selectDevice, saveDevicePrefs } from './accounts.js';
import { REGIONS } from './sboost.js';
import { lineChart, getZoom, setZoom, onZoom, redrawCharts } from './chart.js';
import { gridTimeline, gridStreak, GRID_ON_VOLTS } from './grid.js';
import { power, powerText, fixed, kwh, duration, ago, parseLocal, ymd, esc, isNum, setPowerUnits, bidi, setClockFormat, deviceClockFormat, timeOfDay, axisTime, stampTime, clockTime, clockDateTime, readingAge, looksLikeLocalTimeInUtc, observedReadingClock } from './format.js';
import { t, tn, tv, setLang, getLang, isRTL, locale } from './i18n.js';
import { calendarDate, historyPeriod, shiftDate, dayEnergy, summarizeHistory } from './history.js';

const formatDayFraction = timeOfDay;

// ---------------------------------------------------------------- state
const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* storage unavailable: preferences last for this visit only */
    }
  },
};
const $ = (sel, root = document) => root.querySelector(sel);
const main = $('#main');
const state = {
  api: null,
  devices: [],
  sn: null,
  live: null,
  liveError: null,
  seenAt: null,
  clockSamples: [],
  inverterOffsetSeconds: null,
  checkedClockReading: null,
  shiftedClockReading: null,
  loading: false,
  todayError: false,
  today: null, // { date, points, at }
  settings: null, // { fields }
  values: {}, // setting id -> key
  pending: new Set(),
  prefs: loadPrefs(),
  devicePrefs: {},
};
let view = null; // { name, update?, destroy? }
setPowerUnits(state.prefs.powerUnits);
setClockFormat(state.prefs.clock);
setLang(state.prefs.lang);
const STALE_MS = 20 * 60_000; // ~4 missed uploads

// Track when this browser first saw the current reading independently of the inverter clock.
function noteReading(live) {
  const m = live?.metrics || {};
  const sig = [live?.time, m.pvPower, m.loadPower, m.batteryVoltage, m.batterySoc, m.gridVoltage].join('|');
  const rec = state.devicePrefs.seen;
  const now = Date.now();
  const observedAt = rec?.sig === sig && isNum(rec.observedAt) ? rec.observedAt : now;
  let samples = Array.isArray(rec?.samples) ? rec.samples : [];
  if (live?.time && samples.at(-1)?.time !== live.time) {
    samples = [...samples.slice(-2), { time: live.time, seenAt: observedAt }];
  }
  if (samples !== rec?.samples || observedAt !== rec?.observedAt || sig !== rec?.sig) {
    state.devicePrefs.seen = { sig, observedAt, samples };
    saveInverterPrefs();
  }
  state.seenAt = observedAt;
  state.clockSamples = live?.time ? samples : [];
}

// "Today" as the inverter's clock sees it, so its day history lines up.
// The day history's timestamps follow the inverter's local time, which normally matches this
// device. (The live reading's own timestamp can be hours off, so it isn't used for this.)
function deviceToday() {
  return ymd(new Date());
}
let pollTimer = null;

function loadPrefs() {
  const d = { refreshSec: 60, theme: 'system', powerUnits: 'W', hiddenSeries: [], clock: deviceClockFormat(), lang: /^ar\b/i.test(navigator.language || '') ? 'ar' : 'en' };
  try {
    return { ...d, ...JSON.parse(store.get('wpc.prefs') || '{}') };
  } catch {
    return d;
  }
}
function savePrefs() {
  store.set('wpc.prefs', JSON.stringify(state.prefs));
}

function saveInverterPrefs() {
  if (state.api.account) saveDevicePrefs(state.api.account, state.sn, state.devicePrefs);
  else {
    state.prefs.demo = state.devicePrefs;
    savePrefs();
  }
}

function readingCorrection() {
  const hours = state.devicePrefs.correction;
  return isNum(hours) && Math.abs(hours) <= 26 ? hours : 0;
}

function resetReadingClock() {
  state.clockSamples = [];
  state.inverterOffsetSeconds = null;
  state.checkedClockReading = null;
  state.shiftedClockReading = null;
}

async function updateReadingClock(api, sn, time) {
  if (!time || !api.readingTimezone) return;
  const current = () => state.api === api && state.sn === sn && state.live?.time === time;
  const zone = await api.readingTimezone(sn).catch(() => null);
  if (!current() || !zone) return;
  state.inverterOffsetSeconds = zone.offsetSeconds;
  if (!readingCorrection() && zone.plantId && state.checkedClockReading !== time
    && looksLikeLocalTimeInUtc(time, zone.offsetSeconds, state.seenAt)) {
    state.checkedClockReading = time;
    const fresh = await api.reportsFreshReadings(sn, zone.plantId).catch(() => false);
    if (current() && fresh) state.shiftedClockReading = time;
  }
  if (current()) setFreshness();
}

const C = { solar: 'var(--solar)', battery: 'var(--battery)', load: 'var(--load)', grid: 'var(--grid)' };
const TH = 40; // watts below which a flow counts as idle

// ---------------------------------------------------------------- icons
const ICON = {
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12Q12-4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg>',
  sliders: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2 6h4m4 0h8M2 14h8m4 0h4"/><circle cx="8" cy="6" r="2"/><circle cx="12" cy="14" r="2"/></svg>',
  solar: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 9h18l3 13H4z"/><path d="M5.5 15.5h21M12.5 9l-1.5 13M19.5 9l1.5 13M16 22v5M11 27h10"/></svg>',
  grid: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M16 3l-7 26M16 3l7 26M10.5 11h11M9 17h14M7.5 23h17M5 11h22"/></svg>',
  load: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 14L16 5l11 9v13H5z"/><path d="M17 13l-4 6h5l-3 5" stroke-linecap="round"/></svg>',
  battery: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="6" y="8" width="20" height="20" rx="3"/><path d="M11 8V5h4v3M17 8V5h4v3M11 15h4M19 15h4M21 13v4" stroke-linecap="round"/></svg>',
  inverter: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="5" width="22" height="22" rx="4"/><path d="M10 13h6M10 20c1.5-2.5 3-2.5 4.5 0s3 2.5 4.5 0 3-2.5 4.5 0" /></svg>',
  down: '<svg viewBox="0 0 14 14"><path d="M7 2v9M3.5 7.5L7 11l3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  right: '<svg viewBox="0 0 14 14"><path d="M2 7h9M7.5 3.5L11 7l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  check: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 10.5l3 3 7-7"/></svg>',
  alert: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 3l8 14H2z" stroke-linejoin="round"/><path d="M10 8v4M10 14.5v.5"/></svg>',
  prev: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12.5 4.5L7 10l5.5 5.5"/></svg>',
  next: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7.5 4.5L13 10l-5.5 5.5"/></svg>',
  download: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 3v10M6 9l4 4 4-4M4 16h12"/></svg>',
  refresh: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3.5h-3.5"/></svg>',
  moon: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M16.5 12.3A6.8 6.8 0 0 1 7.7 3.5a6.8 6.8 0 1 0 8.8 8.8z"/></svg>',
  sun: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="3.4"/><path d="M10 1.8v2M10 16.2v2M1.8 10h2M16.2 10h2M4.2 4.2l1.4 1.4M14.4 14.4l1.4 1.4M4.2 15.8l1.4-1.4M14.4 5.6l1.4-1.4"/></svg>',
};

// ---------------------------------------------------------------- boot
init();

async function init() {
  applyTheme();
  applyStaticText();
  $('#themeBtn').addEventListener('click', toggleTheme);
  $('#langBtn').addEventListener('click', () => switchLang(getLang() === 'ar' ? 'en' : 'ar'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', syncTopButtons);
  window.addEventListener('hashchange', () => state.sn && route());
  $('#exit-demo').onclick = () => signOut();
  $('#freshness').addEventListener('click', () => refresh(true));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.api) refresh();
  });
  $('#switch-inverter').onclick = showInverters;
  window.addEventListener('storage', (event) => {
    const account = state.api?.account;
    if (account?.remembered && event.newValue === null && !accounts().some((a) => a.id === account.id)) {
      $('#inverters').close();
      $('#confirm').close();
      start(resume());
    }
  });
  const api = resume() || (wantsDemo() ? demo() : null);
  if (!api) return renderLogin();
  await start(api);
}

function resetDashboard() {
  clearTimeout(pollTimer);
  state.api?.close?.();
  view?.destroy?.();
  view = null;
  setZoom('today', null);
  setZoom('hist', null);
  $('#toasts').replaceChildren();
  $('#banner').hidden = true;
  $('#exit-demo').hidden = true;
  $('#switch-inverter').hidden = true;
  $('.tabs').hidden = true;
  $('#freshness').hidden = true;
  Object.assign(state, {
    api: null, devices: [], sn: null, live: null, liveError: null, seenAt: null, loading: false,
    today: null, todayError: false, yesterday: null, yesterdayLoading: false, settings: null,
    pending: new Set(), values: {}, priorityTried: null, devicePrefs: {},
  });
  resetReadingClock();
}

function accountLabel(account) {
  let source = 'WatchPower';
  if (account.provider === 'sboost') source = 'S-Boost · ' + t(account.api === REGIONS.Europe ? 'Europe' : 'Asia');
  else if (account.api !== DEFAULT_API) source += ' · ' + new URL(account.api).host;
  return source + ' · ' + account.username;
}

async function start(api, requested = api?.account?.sn) {
  resetDashboard();
  if (!api) return renderLogin();
  state.api = api;
  document.body.classList.remove('signed-out');
  syncTopButtons();
  $('#switch-inverter').hidden = !api.account;
  $('#switch-inverter').title = t('Switch inverter');
  $('#deviceName').textContent = requested || t('Inverter Console');
  $('#deviceSub').hidden = !api.account;
  $('#deviceSub').textContent = api.account ? accountLabel(api.account) : '';
  main.innerHTML = `<section class="panel hero"><div class="hero-state"><p class="hero-headline"><span class="skeleton">${t('Connecting to your inverter')}</span></p></div></section>`;
  try {
    const devices = await api.devices();
    if (state.api !== api) return;
    state.devices = devices;
    const sn = requested || devices[0]?.sn;
    if (api.account) selectDevice(api.account, devices, sn);
    if (!devices.some((d) => d.sn === sn)) {
      return showFatal(new Error(t('Inverter unavailable. Choose another inverter or try again.')), requested);
    }
    state.sn = sn;
    const prefs = api.account?.preferences;
    if (api.mode === 'demo') state.devicePrefs = state.prefs.demo || {};
    else if (prefs && Object.hasOwn(prefs, sn)) state.devicePrefs = prefs[sn];
  } catch (err) {
    if (state.api === api) showFatal(err, requested);
    return;
  }
  $('.tabs').hidden = false;
  $('[data-tab="controls"]').hidden = Boolean(api.readOnly);
  $('#freshness').hidden = false;
  renderChrome();
  route();
  refresh(true);
}

function signOut() {
  if (state.api?.account) forgetAccount(state.api.account.id);
  setDemo(false);
  start(resume());
}

function addAccount(previous = null, message = '') {
  resetDashboard();
  renderLogin({ previous, message });
}

function showInverters() {
  const dialog = $('#inverters');
  const all = accounts();
  dialog.innerHTML = `<div class="picker">
    <h2 id="picker-title">${t('Switch inverter')}</h2>
    ${all.map((account, i) => `<section>
      <h3><bdi>${esc(accountLabel(account))}</bdi></h3>
      ${(account.devices || []).map((device, j) => {
        const current = state.api?.account?.id === account.id && device.sn === state.sn;
        return `<button class="inverter-row" type="button" data-account="${i}" data-device="${j}" aria-pressed="${current}">
          ${ICON.inverter}<span><strong dir="auto">${esc(device.alias || device.sn)}</strong>
          <small><bdi>${esc([device.plant !== device.alias && device.plant, device.sn].filter(Boolean).join(' · '))}</bdi></small></span>
          ${current ? ICON.check : ''}
        </button>`;
      }).join('') || `<button class="btn" type="button" data-account="${i}">${t('Try again')}</button>`}
    </section>`).join('')}
    <div class="sheet-actions">
      <button class="btn ghost" type="button" id="picker-close">${t('Cancel')}</button>
      <button class="btn primary" type="button" id="picker-add">+ ${t('Add account')}</button>
    </div>
  </div>`;
  $('#picker-close').onclick = () => dialog.close();
  $('#picker-add').onclick = () => {
    dialog.close();
    addAccount();
  };
  dialog.querySelectorAll('[data-account]').forEach((button) => {
    button.onclick = () => {
      const a = all[button.dataset.account];
      dialog.close();
      if (button.getAttribute('aria-pressed') !== 'true') start(resume(a.id), a.devices?.[button.dataset.device]?.sn);
    };
  });
  dialog.showModal();
}

function schedule() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(() => refresh(), state.prefs.refreshSec * 1000);
}

async function refresh(manual = false) {
  if (state.loading || !state.sn) return;
  const { api, sn } = state;
  const current = () => state.api === api && state.sn === sn;
  state.loading = true;
  setFreshness();
  try {
    const live = await api.live(sn);
    if (!current()) return;
    state.live = live;
    state.liveError = null;
    noteReading(state.live);
    setFreshness();
    updateReadingClock(api, sn, live.time);
    // Show live readings immediately while the portal loads the chart series.
    if (api.readOnly) {
      renderChrome();
      view?.update?.();
    }
    const today = deviceToday();
    if (!state.today || state.today.date !== today || Date.now() - state.today.at > 5 * 60_000 || manual) {
      const d = await api.day(sn, today).catch(() => null);
      if (current()) {
        state.todayError = !d;
        if (d) state.today = { ...d, at: Date.now() };
        else if (state.today?.date !== today) state.today = null;
      }
    }
  } catch (err) {
    if (!current()) return;
    if (err.kind === 'auth') {
      resetDashboard();
      state.api = api;
      $('#switch-inverter').hidden = false;
      return showFatal(err, sn);
    }
    state.liveError = err;
    if (manual) toast(err.message, 'bad');
  } finally {
    if (current()) {
      state.loading = false;
      setFreshness();
      renderChrome();
      view?.update?.();
      schedule();
    }
  }
}

// ---------------------------------------------------------------- chrome
function setFreshness() {
  const btn = $('#freshness');
  const text = $('#freshnessText');
  const note = $('#reading-age');
  const correctionHours = readingCorrection();
  const reported = state.live?.time;
  const wasShifted = reported && reported === state.shiftedClockReading && !correctionHours;
  const time = wasShifted ? reported.slice(0, -1) : reported;
  const reportedAge = readingAge(time, state.seenAt, { correctionHours, offsetSeconds: state.inverterOffsetSeconds });
  const observedClock = !correctionHours && !wasShifted && state.api?.mode === 'live'
    && observedReadingClock(state.clockSamples, state.inverterOffsetSeconds);
  const age = observedClock ? (observedClock.date && { date: observedClock.date, approximate: true }) : reportedAge;
  const firstSeen = state.live && state.seenAt ? new Date(state.seenAt) : null;
  const stale = Date.now() - (age?.date.getTime() ?? firstSeen?.getTime() ?? Date.now()) > STALE_MS;
  const status = age
    ? t('Reading {ago}', { ago: ago(age.date) })
    : firstSeen ? t('Seen here {ago}', { ago: ago(firstSeen) }) : t(state.live ? 'Reading age unknown' : state.liveError ? 'Offline' : 'Loading');
  const detail = age
    ? t(age.approximate || wasShifted ? 'Reading {ago} (estimated)' : 'Reading {ago}', { ago: ago(age.date) })
    : [t('Reading age unknown'), firstSeen && t('First seen here {ago}.', { ago: ago(firstSeen) })].filter(Boolean).join(' · ');
  btn.dataset.state = state.loading ? 'busy' : state.liveError ? 'error' : stale ? 'stale' : age ? 'ok' : firstSeen ? 'uncertain' : '';
  text.textContent = status;
  const cadence = t('Inverter readings usually arrive every 5 minutes.');
  const clock = age?.date ?? parseLocal(state.live?.time);
  const clockLabel = age ? 'Reading time on this device is {clock}.' : 'Inverter clock: {clock}.';
  const unverified = !state.api?.readOnly && (!age || observedClock) && reportedAge && t('Unverified WatchPower age is {ago}.', { ago: ago(reportedAge.date) });
  btn.title = [age || state.live ? detail : status, unverified, isNum(clock?.getTime()) && t(clockLabel, { clock: clockDateTime(clock) }), cadence, t('Click to refresh.')].filter(Boolean).join(' ');
  btn.setAttribute('aria-label', `${age || state.live ? detail : status}. ${t('Refresh now')}`);
  if (note) {
    note.hidden = !state.live;
    note.textContent = detail;
    note.title = cadence;
    note.dataset.state = btn.dataset.state;
  }
}
setInterval(setFreshness, 30_000);

function renderChrome() {
  const dev = state.live?.device || state.devices.find((d) => d.sn === state.sn);
  if (dev) {
    const simulated = state.api.mode === 'demo';
    const sameAlias = state.devices.some((d) => d.sn !== dev.sn && d.alias === dev.alias);
    $('#deviceName').textContent = simulated ? t('Home inverter') : sameAlias ? dev.alias + ' · ' + dev.sn : dev.alias || dev.sn;
    $('#deviceSub').hidden = simulated;
    $('#deviceSub').textContent = simulated ? '' : accountLabel(state.api.account);
    $('#switch-inverter').title = t('Switch inverter') + ' · ' + dev.sn;
    $('#exit-demo').hidden = !simulated;
    $('#exit-demo').textContent = t('Demo · Exit');
    $('#exit-demo').title = t('Sign in to your inverter');
  }
  const notes = [];
  const m = state.live?.metrics;
  if (state.liveError) {
    const tip = state.liveError.kind === 'network' ? ` ${t('If you use a VPN, try turning it off.')}` : '';
    notes.push(`<div class="bad">${ICON.alert}<span>${esc(t("Couldn't load new data: {msg}", { msg: state.liveError.message }))}${esc(tip)}</span><button class="btn ghost" type="button" data-retry>${t('Try again')}</button></div>`);
  }
  if (state.live?.partial && !state.liveError) {
    notes.push(`<div class="warn">${ICON.alert}<span>${t('Some S-Boost readings are unavailable.')}</span></div>`);
  }
  if (state.todayError && !state.liveError) {
    const message = t(state.today ? 'Daily totals and charts may be out of date.' : 'Daily totals and charts are unavailable.');
    notes.push(`<div class="warn">${ICON.alert}<span>${message}</span><button class="btn ghost" type="button" data-retry>${t('Try again')}</button></div>`);
  }
  if (state.seenAt && Date.now() - state.seenAt > STALE_MS) {
    notes.push(`<div class="warn">${ICON.alert}<span>${t('No new readings for {d}. The datalogger normally sends one every 5 minutes, so check its power and Wi-Fi.', { d: duration((Date.now() - state.seenAt) / 3600_000, { gen: true }) })}</span></div>`);
  }
  if (m && isNum(m.gridVoltage) && m.gridVoltage < GRID_ON_VOLTS) {
    const rt = runtime(m);
    const st = todayGrid()?.streak;
    const head = st && !st.up
      ? t(st.beforeYesterday ? 'Grid power has been out for more than {d} (since {time}).' : 'Grid power has been out for {d} (since {time}).', { d: hoursText(st.hours, true), time: clockText(st.since) })
      : t('Grid power is out.');
    const body = rt?.left ? t('Estimated battery time remaining at this load: {d}.', { d: rt.left }) : '';
    notes.push(`<div class="bad">${ICON.alert}<span><strong>${esc(head)}</strong> ${esc(body)}</span></div>`);
  }
  const banner = $('#banner');
  banner.innerHTML = notes.join('');
  banner.hidden = !notes.length;
  banner.querySelector('[data-retry]')?.addEventListener('click', () => refresh(true));
}

function applyTheme() {
  const th = state.prefs.theme;
  if (th === 'light' || th === 'dark') document.documentElement.dataset.theme = th;
  else delete document.documentElement.dataset.theme;
  store.set('wpc.theme', th);
  syncTopButtons();
}
function effectiveTheme() {
  if (state.prefs.theme === 'light' || state.prefs.theme === 'dark') return state.prefs.theme;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function toggleTheme() {
  state.prefs.theme = effectiveTheme() === 'dark' ? 'light' : 'dark';
  savePrefs();
  applyTheme();
  main.querySelectorAll('[data-theme-opt]').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.themeOpt === state.prefs.theme)));
}

function syncTopButtons() {
  const tb = $('#themeBtn'), lb = $('#langBtn');
  if (!tb || !lb) return;
  const dark = effectiveTheme() === 'dark';
  tb.innerHTML = dark ? ICON.sun : ICON.moon;
  tb.setAttribute('aria-label', t(dark ? 'Switch to light mode' : 'Switch to dark mode'));
  tb.title = tb.getAttribute('aria-label');
  // The language button names the other language, in that language.
  const ar = getLang() === 'ar';
  lb.textContent = !state.api ? (ar ? 'English' : 'العربية') : (ar ? 'EN' : 'ع');
  lb.lang = ar ? 'en' : 'ar';
  lb.setAttribute('aria-label', ar ? 'English' : 'العربية');
  lb.title = lb.getAttribute('aria-label');
}

/** Text that lives in index.html. */
function applyStaticText() {
  document.querySelectorAll('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  syncTopButtons();
}

function switchLang(l) {
  state.prefs.lang = l;
  savePrefs();
  setLang(l);
  applyStaticText();
  if (!state.api) {
    // Keep the existing inputs, including password-manager values and custom server.
    document.title = `${t('Sign in')} | ${t('Inverter Console')}`;
    $('#deviceName').textContent = t('Inverter Console');
    $('#deviceSub').textContent = 'WatchPower · S-Boost';
    for (const option of $('#l-region').options) option.textContent = t(option.value);
    $('#l-err').textContent = '';
    $('#l-help').hidden = true;
    $('#l-show').setAttribute('aria-label', t($('#l-pw').type === 'password' ? 'Show password' : 'Hide password'));
    return;
  }
  if (!state.sn) return;
  setFreshness();
  renderChrome();
  route();
}

// ---------------------------------------------------------------- router
function route() {
  view?.destroy?.();
  view = null;
  // Hash routes keep the history period and date on any static host.
  const hash = location.hash.slice(1);
  const params = new URLSearchParams();
  const historyRoute = hash.match(/^(history-outages|history|outages)-(?:(week|month)-)?(\d{4}-\d{2}-\d{2})$/);
  if (historyRoute) {
    params.set('period', historyRoute[2] || 'day');
    params.set('date', historyRoute[3]);
  }
  const path = historyRoute?.[1] || hash;
  const isOutages = path === 'history-outages' || path === 'outages';
  if (path === 'controls' && state.api.readOnly) {
    history.replaceState(null, '', '#overview');
    return route();
  }
  const name = isOutages ? 'history' : ['overview', 'history', 'controls', 'device'].includes(path) ? path : 'overview';
  document.querySelectorAll('.tabs a').forEach((a) => {
    if (a.dataset.tab === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  view = { overview: Overview, history: isOutages ? OutageHistory : History, controls: Controls, device: Device }[name](params);
  setFreshness();
  document.title = `${t({ overview: 'Overview', history: isOutages ? 'Outage history' : 'History', controls: 'Controls', device: 'Device' }[name])} | ${t('Inverter Console')}`;
  if (!route.first) main.focus({ preventScroll: true });
  route.first = false;
  window.scrollTo(0, 0);
}
route.first = true;

// ---------------------------------------------------------------- shared helpers
function runtime(m, kwhCap = state.devicePrefs.batteryKwh, reserve = state.devicePrefs.batteryReserve ?? 10) {
  if (!isNum(kwhCap) || kwhCap <= 0 || !isNum(m?.batterySoc) || !isNum(m.batteryPower)) return null;
  const usable = (soc) => (kwhCap * 1000 * Math.max(0, soc)) / 100;
  if (m.batteryPower < -TH) {
    const h = usable(m.batterySoc - reserve) / -m.batteryPower;
    return { left: duration(h), leftGen: duration(h, { gen: true }) };
  }
  if (m.batteryPower > TH && m.batterySoc < 99) {
    const h = usable(100 - m.batterySoc) / m.batteryPower;
    return { full: duration(h), fullGen: duration(h, { gen: true }) };
  }
  return null;
}

// This estimate is local to the browser. It never changes the inverter cut-off.
function editBatteryEstimate() {
  const dialog = document.createElement('dialog');
  dialog.className = 'sheet estimate';
  dialog.setAttribute('aria-labelledby', 'estimate-title');
  dialog.innerHTML = `
    <form>
      <h2 id="estimate-title">${t('Battery estimate')}</h2>
      <p class="muted">${t('These values only affect estimates in this browser. Your inverter settings stay the same.')}</p>
      <div class="field">
        <label for="estimate-size">${t('Battery size')} (kWh)</label>
        <input class="input" id="estimate-size" type="number" dir="ltr" min="0.5" max="200" step="0.1" inputmode="decimal" required placeholder="9.6">
        <span class="hint">${t('For example, 48 V × 200 Ah = 9.6 kWh.')}</span>
      </div>
      <div class="field">
        <label for="estimate-reserve">${t('Battery reserve')} (%)</label>
        <input class="input" id="estimate-reserve" type="number" dir="ltr" min="0" max="99" step="1" inputmode="numeric" required>
        <span class="hint">${t('Time remaining is estimated until the charge reaches this level.')}</span>
      </div>
      <output for="estimate-size estimate-reserve"></output>
      <div class="sheet-actions">
        <button class="btn ghost" type="button">${t('Cancel')}</button>
        <button class="btn primary" type="submit">${t('Save estimate')}</button>
      </div>
    </form>`;
  main.append(dialog);
  const size = $('#estimate-size'), reserve = $('#estimate-reserve'), result = $('output', dialog);
  size.value = state.devicePrefs.batteryKwh ?? '';
  reserve.value = state.devicePrefs.batteryReserve ?? 10;
  const preview = () => {
    result.hidden = !size.validity.valid || !reserve.validity.valid;
    if (result.hidden) return;
    const metrics = state.live?.metrics;
    const rt = runtime(metrics, size.valueAsNumber, reserve.valueAsNumber);
    const available = isNum(metrics?.batterySoc)
      ? size.valueAsNumber * Math.max(0, metrics.batterySoc - reserve.valueAsNumber) / 100 : null;
    result.textContent = [
      available !== null && t('Available above reserve: {energy}.', { energy: bidi(`${available.toFixed(2)}\u00a0kWh`) }),
      rt?.left ? t('Lasts about {d}', { d: rt.leftGen }) : rt?.full ? t('Full in about {d}', { d: rt.fullGen }) : '',
    ].filter(Boolean).join('\n');
    result.hidden = !result.textContent;
  };
  dialog.oninput = preview;
  preview();
  $('button', dialog).onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  $('form', dialog).onsubmit = (event) => {
    event.preventDefault();
    state.devicePrefs.batteryKwh = size.valueAsNumber;
    state.devicePrefs.batteryReserve = reserve.valueAsNumber;
    saveInverterPrefs();
    dialog.close();
    renderChrome();
    view?.update?.();
    toast(t('Battery estimate saved.'));
  };
  dialog.showModal();
}

function describe(m) {
  const pv = m.pvPower || 0, load = m.loadPower || 0, bp = m.batteryPower || 0, grid = m.gridPower || 0;
  let head;
  if (!isNum(m.loadPower)) head = 'Home consumption unavailable';
  else if (load <= TH && pv <= TH && grid <= TH && Math.abs(bp) <= TH) head = 'Standing by';
  else if (pv > TH && grid <= TH) head = bp > TH ? 'Solar is powering the house and charging the battery' : bp < -TH ? 'Solar and battery are sharing the load' : 'Solar is powering the house';
  else if (pv > TH && grid > TH) head = 'Solar and grid are sharing the load';
  else if (grid > TH) head = bp > TH ? 'On grid power, charging the battery' : 'Running on grid power';
  else if (bp < -TH) head = 'Running on battery';
  else head = 'Power source unknown';

  const parts = [];
  if (isNum(m.loadPower)) parts.push(t('The house is using {p}.', { p: powerText(load) }));
  if (Math.abs(bp) > TH) parts.push(t(bp > 0 ? 'Battery charging at {p}.' : 'Battery supplying {p}.', { p: powerText(Math.abs(bp)) }));
  return { head: t(head), sub: parts.join(' ') };
}

// Asks the inverter for its output priority once, for dataloggers that don't report it.
async function loadOutputPriority() {
  if (state.priorityTried || !state.api) return;
  const { api, sn } = state;
  const current = () => state.api === api && state.sn === sn;
  state.priorityTried = 'loading';
  try {
    const settings = state.settings || await api.settings(sn);
    if (!current()) return;
    state.settings = settings;
    const f = findField(settings.fields, /output source priority|output priority/i);
    if (f) {
      const k = toKey(f, await api.settingValue(sn, f.id));
      if (current() && k !== null) state.values[f.id] = k;
    }
  } catch {
    /* shown as "See Controls" */
  } finally {
    if (current()) {
      state.priorityTried = 'done';
      view?.update?.();
    }
  }
}

function prettyMode(s) {
  if (!s) return '–';
  const translated = tv(String(s).trim());
  if (translated !== String(s).trim()) return translated;
  const low = String(s).trim().toLowerCase();
  return low.charAt(0).toUpperCase() + low.slice(1);
}

function wireState(w) {
  const watts = Math.abs(w || 0);
  if (watts <= TH) return { flow: null, dur: 0 };
  const dur = 1.5 - 1.1 * Math.sqrt(Math.min(1, watts / 5000));
  return { flow: w > 0 ? 'fwd' : 'rev', dur };
}

function valueHTML(w, { approx = false } = {}) {
  const p = power(w);
  return `${approx && isNum(w) && w > TH ? '≈ ' : ''}${p.v}<small>${p.u}</small>`;
}

function emptyHTML(title, body, action = '') {
  return `<div class="empty"><strong>${esc(title)}</strong><span>${esc(body)}</span>${action}</div>`;
}

// ---------------------------------------------------------------- power chart pieces
const SERIES_DEFS = [
  { key: 'pv', label: 'Solar', color: C.solar, area: true, areaFill: 'var(--solar-wash)' },
  { key: 'load', label: 'Home', color: C.load },
  { key: 'grid', label: 'Grid', color: C.grid, dash: true },
  { key: 'bp', label: 'Battery', color: C.battery, note: '+ charging, − discharging' },
];
/** The power chart's series, with labels in the current language. */
const powerSeries = () => SERIES_DEFS.map((s) => ({ ...s, label: t(s.label), note: s.note && t(s.note) }));
const isHidden = (key) => (state.prefs.hiddenSeries || []).includes(key);

function legendHTML() {
  return `<div class="legend toggles" role="group" aria-label="${t('Lines shown on the chart')}">${powerSeries().map(
    (s) => `<button type="button" class="legend-item" data-series="${s.key}" aria-pressed="${!isHidden(s.key)}" title="${esc(`${s.note ? `${s.label}: ${s.note}. ` : ''}${t('Show or hide this line')}`)}">
      <i class="swatch${s.dash ? ' dashed' : ''}" style="--c:${s.color}"></i>${s.label}${s.note ? `<small>${s.note}</small>` : ''}</button>`,
  ).join('')}</div>`;
}
function wireLegend(root) {
  root.querySelectorAll('.legend-item').forEach((b) => {
    b.onclick = () => {
      const key = b.dataset.series;
      const hidden = new Set(state.prefs.hiddenSeries || []);
      if (hidden.has(key)) hidden.delete(key);
      else {
        if (SERIES_DEFS.filter((s) => !hidden.has(s.key)).length <= 1) return toast(t('Keep at least one line on the chart.'));
        hidden.add(key);
      }
      state.prefs.hiddenSeries = [...hidden];
      savePrefs();
      document.querySelectorAll(`.legend-item[data-series="${key}"]`).forEach((x) => x.setAttribute('aria-pressed', String(!hidden.has(key))));
      redrawCharts();
    };
  });
}

const RANGES = [
  { id: 'day', label: 'Whole day', range: [0, 1] },
  { id: 'last3', label: 'Last 3 h' },
  { id: 'night', range: [0, 0.25] },
  { id: 'morning', range: [0.25, 0.5] },
  { id: 'afternoon', range: [0.5, 0.75] },
  { id: 'evening', range: [0.75, 1] },
];
/** "06–12" in 24-hour time; "6 AM–12 PM" in 12-hour time. */
function rangeLabel([a, b]) {
  if (state.prefs.clock !== '12') return `${String(a * 24).padStart(2, '0')}–${String(b * 24).padStart(2, '0')}`;
  return `${axisTime(a)}–${axisTime(b)}`;
}
function zoomBarHTML(group) {
  return `<div class="zoombar" data-group="${group}">
    <div class="zoom-chips" role="group" aria-label="${t('Time range')}">${RANGES.map((r) => `<button type="button" class="chip" data-range="${r.id}" aria-pressed="false">${r.label ? t(r.label) : rangeLabel(r.range)}</button>`).join('')}</div>
    <span class="zoom-note" aria-live="polite"></span>
  </div>`;
}
/** @param {() => number|null} lastF  latest data point as a fraction of the day */
function wireZoomBar(root, group, lastF) {
  const bar = root.querySelector(`.zoombar[data-group="${group}"]`);
  const rangeOf = (id) => {
    if (id === 'last3') {
      const end = Math.min(1, Math.max(0.125, (lastF() ?? 1) + 5 / 1440));
      return [end - 0.125, end];
    }
    return RANGES.find((r) => r.id === id).range;
  };
  const sync = () => {
    const z = getZoom(group);
    const whole = z.from <= 0 && z.to >= 1;
    bar.querySelectorAll('.chip').forEach((c) => {
      const [a, b] = rangeOf(c.dataset.range);
      c.setAttribute('aria-pressed', String(Math.abs(a - z.from) < 1e-6 && Math.abs(b - z.to) < 1e-6));
    });
    bar.querySelector('.zoom-note').innerHTML = whole
      ? t('Drag across a chart to zoom in')
      : `${t('Showing {from}–{to}', { from: formatDayFraction(z.from), to: formatDayFraction(z.to) })} <button type="button" class="linkbtn" data-reset>${t('Show whole day')}</button>`;
    bar.querySelector('[data-reset]')?.addEventListener('click', () => setZoom(group, null));
  };
  bar.querySelectorAll('.chip').forEach((c) => {
    c.onclick = () => {
      const [from, to] = rangeOf(c.dataset.range);
      setZoom(group, { from, to });
    };
  });
  sync();
  return onZoom(group, sync);
}

// ---------------------------------------------------------------- grid availability
const fracOf = (date, t) => (t.getTime() - parseLocal(`${date}T00:00:00`).getTime()) / 86400000;
/**
 * "Now" as a fraction of `date`, on the same clock as that day's history.
 * Uses this device's clock when it agrees with the latest reading. If the datalogger's
 * clock is off (its latest reading looks far in the past or future while readings are
 * still arriving), counts forward from that latest reading instead.
 */
function deviceNowF(date, points = state.today?.date === date ? state.today.points : null) {
  const clamp = (f) => Math.min(1, Math.max(0, f));
  const browserF = fracOf(date, new Date());
  const lastT = points?.at(-1)?.t;
  if (!lastT) return clamp(browserF);
  const lastF = fracOf(date, parseLocal(lastT));
  const lagMin = (browserF - lastF) * 1440;
  const fresh = state.seenAt && Date.now() - state.seenAt <= STALE_MS;
  if ((lagMin >= -10 && lagMin <= 45) || !fresh) return clamp(Math.max(browserF, lastF));
  const sinceFetch = Math.min(10, (Date.now() - (state.today?.at || Date.now())) / 60000);
  return clamp(lastF + sinceFetch / 1440);
}
function prevDate(date) {
  const d = parseLocal(`${date}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return ymd(d);
}
function liveGridUp() {
  const v = state.live?.metrics?.gridVoltage;
  return isNum(v) ? v >= GRID_ON_VOLTS : null;
}
/** Today's grid picture: timeline, current streak, and whether yesterday is needed. */
function todayGrid() {
  if (!state.today) return null;
  const date = state.today.date;
  const nowF = deviceNowF(date);
  const tl = gridTimeline(state.today.points, date, nowF);
  if (!tl.available) return { tl, streak: null, nowF, date };
  const yest = state.yesterday?.date === prevDate(date) ? gridTimeline(state.yesterday.points, state.yesterday.date, 1) : null;
  const streak = gridStreak(tl, yest, liveGridUp(), nowF);
  if (streak && streak.since <= 1e-6 && !yest && state.api && !state.yesterdayLoading) {
    const { api, sn } = state;
    state.yesterdayLoading = true;
    api.day(sn, prevDate(date), 'outages')
      .catch(() => ({ date: prevDate(date), points: [] }))
      .then((day) => {
        if (api !== state.api || sn !== state.sn) return;
        state.yesterdayLoading = false;
        if (date !== state.today?.date) return;
        state.yesterday = day;
        view?.update?.();
        renderChrome();
      });
  }
  return { tl, streak, nowF, date };
}
const clockText = (f) => (f < 0 ? t('yesterday {time}', { time: formatDayFraction(f + 1) }) : formatDayFraction(f));
const sinceText = (f) => (f < 0 ? t('since yesterday at {time}', { time: formatDayFraction(f + 1) }) : t('since {time}', { time: formatDayFraction(f) }));
const hoursText = (h, gen = false) => (h < 1 / 60 ? (getLang() === 'ar' ? 'أقل من دقيقة' : 'under a minute') : duration(h, { gen }));

function gridPanelHTML(g, { isToday, zoomGroup }) {
  if (!g || !g.tl.available) {
    return `<p class="muted">${t(isToday ? "This datalogger doesn't record grid voltage in its history, so outages can't be tracked yet." : "This datalogger doesn't record grid voltage in its history, so outages can't be tracked for this day.")}</p>`;
  }
  const { tl, streak, nowF } = g;
  const stateHTML = streak
    ? `<div class="grid-state ${streak.up ? 'on' : 'off'}">
        <span class="grid-dot" aria-hidden="true"></span>
        <div><strong>${t(streak.up ? 'Grid is on' : 'Grid is out')}</strong>
        <span class="grid-for">${t(streak.beforeYesterday ? 'for more than {d}' : 'for {d}', { d: hoursText(streak.hours, true) })}</span>
        <span class="grid-since">${streak.beforeYesterday ? t('since before yesterday') : sinceText(streak.since)}</span></div>
      </div>`
    : '';
  const stat = (label, value, cls = '') => `<div class="grid-stat ${cls}"><span>${label}</span><strong>${value}</strong></div>`;
  const seg = (s) => {
    const label = t(s.up === null ? 'No data' : s.up ? 'Grid on' : 'Grid out');
    return `<span class="tl-seg ${s.up === null ? 'unknown' : s.up ? 'on' : 'off'}" style="left:${(s.from * 100).toFixed(3)}%;width:${((s.to - s.from) * 100).toFixed(3)}%" title="${esc(`${label} ${formatDayFraction(s.from)}–${formatDayFraction(s.to)} (${hoursText((s.to - s.from) * 24)})`)}"></span>`;
  };
  const outageRows = tl.outages.length
    ? tl.outages
        .map((o) => {
          const h = (o.to - o.from) * 24;
          return `<li><span class="when num">${formatDayFraction(o.from)} – ${o.ongoing ? t('now') : formatDayFraction(o.to)}</span>
            <span class="dur num">${o.ongoing ? t('{d} so far', { d: hoursText(h) }) : hoursText(h)}</span>
            <button type="button" class="linkbtn" data-zoom-outage="${o.from},${o.to}">${t('Show on chart')}</button></li>`;
        })
        .join('')
    : `<li class="none">${t(isToday ? 'No outages so far today.' : 'No outages this day.')}</li>`;
  return `
    <div class="grid-top">
      ${stateHTML}
      <div class="grid-stats">
        ${stat(t(isToday ? 'On today' : 'On|total'), duration(tl.on))}
        ${stat(t(isToday ? 'Out today' : 'Out|total'), duration(tl.off), tl.off > 0 ? 'bad' : '')}
        ${stat(t('Outages|count'), String(tl.outages.length))}
        ${tl.unknown >= 0.25 ? stat(t('No data'), duration(tl.unknown)) : ''}
      </div>
    </div>
    <div class="timeline" role="img" aria-label="${esc(t('Grid on {on}, out {off}, {n} outages', { on: duration(tl.on), off: duration(tl.off), n: tl.outages.length }))}">
      <div class="tl-track">${tl.segs.map(seg).join('')}${isToday && nowF < 1 ? `<span class="tl-now" style="left:${(nowF * 100).toFixed(3)}%"></span>` : ''}</div>
      <div class="tl-axis" aria-hidden="true">${[0, 0.25, 0.5, 0.75, 1].map((f) => `<span>${axisTime(f)}</span>`).join('')}</div>
    </div>
    <div class="tl-legend" aria-hidden="true"><span><i class="tl-key on"></i>${t('On|legend')}</span><span><i class="tl-key off"></i>${t('Out|legend')}</span><span><i class="tl-key unknown"></i>${t('No data')}</span></div>
    <h3 class="outage-title">${t('Outages|heading')}</h3>
    <ul class="outages">${outageRows}</ul>`;
}
function wireGridPanel(root, zoomGroup, showPowerChart) {
  root.querySelectorAll('[data-zoom-outage]').forEach((b) => {
    b.onclick = () => {
      const [a, c] = b.dataset.zoomOutage.split(',').map(Number);
      const pad = Math.max(30 / 1440, (c - a) * 0.4);
      showPowerChart();
      setZoom(zoomGroup, { from: a - pad, to: c + pad });
      document.getElementById(zoomGroup === 'today' ? 'pt-title' : 'hp-title')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
    };
  });
}

function layoutControls(summary) {
  return `<details class="panel layout-controls">
      <summary>${ICON.sliders}${t(summary)}</summary>
      <p class="muted">${t('Use the arrows to move sections. Uncheck a section to hide it.')}</p>
      <ul data-layout-options></ul>
      <button class="btn" data-layout-reset type="button">${t('Restore default layout')}</button>
    </details>
    <p data-layout-empty class="muted" hidden>${t('All sections are hidden. Open the layout settings to show them again.')}</p>`;
}

function customizeLayout(container, prefKey, { defaultHidden = [], onChange } = {}) {
  const panels = new Map(Array.from(container.children, (panel) => [panel.dataset.layoutSection, panel]));
  const defaults = [...panels.keys()];
  const saved = state.prefs[prefKey];
  const order = Array.isArray(saved?.order) ? saved.order.filter((key) => defaults.includes(key)) : [];
  const layout = { order: [...new Set(order)], hidden: new Set(Array.isArray(saved?.hidden) ? saved.hidden : defaultHidden) };
  defaults.forEach((key, index) => {
    if (!layout.order.includes(key)) layout.order.splice(layout.order.indexOf(defaults[index - 1]) + 1, 0, key);
  });
  const options = $('[data-layout-options]');

  function apply() {
    for (const key of layout.order) {
      const panel = panels.get(key);
      panel.hidden = layout.hidden.has(key);
      container.append(panel);
    }
    $('[data-layout-empty]').hidden = layout.order.some((key) => !layout.hidden.has(key));
  }
  function drawOptions() {
    options.innerHTML = layout.order.map((key, index) => {
      const label = t(panels.get(key).dataset.layoutLabel);
      return `
      <li>
        <label><input type="checkbox" data-section-visible="${key}" ${layout.hidden.has(key) ? '' : 'checked'}> ${label}</label>
        <div class="section-moves">
          <button class="btn icon" type="button" data-section="${key}" data-move="-1" aria-label="${esc(t('Move {section} up', { section: label }))}" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn icon" type="button" data-section="${key}" data-move="1" aria-label="${esc(t('Move {section} down', { section: label }))}" ${index === layout.order.length - 1 ? 'disabled' : ''}>↓</button>
        </div>
      </li>`;
    }).join('');
  }
  function save() {
    state.prefs[prefKey] = { order: layout.order, hidden: layout.order.filter((key) => layout.hidden.has(key)) };
    savePrefs();
    apply();
    onChange?.();
  }
  function setVisible(key, visible) {
    if (visible === !layout.hidden.has(key)) return;
    if (visible) layout.hidden.delete(key);
    else layout.hidden.add(key);
    $(`[data-section-visible="${key}"]`, options).checked = visible;
    save();
  }

  options.onchange = (event) => {
    const key = event.target.dataset.sectionVisible;
    if (!key) return;
    setVisible(key, event.target.checked);
  };
  options.onclick = (event) => {
    const button = event.target.closest('button[data-move]');
    if (!button) return;
    const key = button.dataset.section;
    const index = layout.order.indexOf(key);
    layout.order.splice(index, 1);
    layout.order.splice(index + Number(button.dataset.move), 0, key);
    save();
    drawOptions();
    const next = $(`[data-section="${key}"][data-move="${button.dataset.move}"]`, options);
    (next.disabled ? $(`[data-section-visible="${key}"]`, options) : next).focus();
  };
  $('[data-layout-reset]').onclick = () => {
    layout.order = [...defaults];
    layout.hidden = new Set(defaultHidden);
    save();
    drawOptions();
  };

  apply();
  drawOptions();
  return { isVisible: (key) => !layout.hidden.has(key), setVisible };
}

// ---------------------------------------------------------------- Overview
function Overview() {
  main.innerHTML = `
  <div class="stack">
    <div class="view-tools">
      <span class="view-date"></span>
      ${layoutControls('Customize overview')}
    </div>
    <div class="stack" id="overview-sections">
    <section class="panel hero" data-layout-section="status" data-layout-label="Inverter status and energy flow" aria-labelledby="headline">
      <div class="hero-state">
        <p class="reading-age" id="reading-age" hidden></p>
        <h1 class="hero-headline" id="headline"><span class="skeleton">${t('Reading the inverter')}</span></h1>
        <p class="hero-sub" id="subline">&nbsp;</p>
        <div class="readouts">
          <div class="readout"><span class="readout-label"><i class="swatch" style="--c:${C.battery}"></i>${t('Battery')}</span><span class="readout-value" id="r-soc">–</span><span class="readout-note" id="r-time"></span><button type="button" class="linkbtn" id="battery-estimate"></button></div>
          <div class="readout"><span class="readout-label">${t(state.api.readOnly ? 'S-Boost' : 'Power source order')}</span><span class="readout-text" id="r-order">–</span></div>
        </div>
      </div>
      <div class="flow" id="flow" aria-label="${t('Where power is flowing right now')}" role="group">
        ${node('solar', t('Solar'))}
        ${wire('solar', 'v')}
        ${node('grid', t('Grid'))}
        ${wire('grid', 'h')}
        <div class="node inverter" id="n-inverter"><span class="node-icon">${ICON.inverter}</span><span class="node-name">${t('Inverter')}</span><span class="node-value" id="v-inverter">–</span></div>
        ${wire('load', 'h')}
        ${node('load', t('Home'))}
        ${wire('battery', 'v')}
        ${node('battery', t('Battery'), '<div class="battery-bar" aria-hidden="true"><span id="bbar" style="width:0%"></span></div>')}
      </div>
    </section>

    <section class="panel today" data-layout-section="totals" data-layout-label="Today so far" aria-label="${t('Today so far')}" id="today"></section>

    <section class="panel" data-layout-section="charts" data-layout-label="Power today" aria-labelledby="pt-title">
      <div class="panel-head">
        <h2 id="pt-title">${t('Power today')}</h2>
        ${legendHTML()}
      </div>
      ${zoomBarHTML('today')}
      <div id="c-power"></div>
    </section>
    <section class="panel" data-layout-section="battery-level" data-layout-label="Battery level" aria-labelledby="c-soc-title">
      <div class="panel-head"><h2 id="c-soc-title">${t('Battery level')}</h2></div><div id="c-soc"></div>
    </section>

    <section class="panel" data-layout-section="grid" data-layout-label="Grid power" aria-labelledby="g-title">
      <div class="panel-head"><h2 id="g-title">${t('Grid power')}</h2><a class="btn ghost" href="#history-outages">${t('Outage history')}</a></div>
      <div id="g-body"><div class="skeleton" style="height:120px"></div></div>
    </section>

    <section class="panel" data-layout-section="readings" data-layout-label="Live readings" aria-labelledby="rd-title">
      <div class="panel-head"><h2 id="rd-title">${t('Live readings')}</h2><a class="btn ghost" href="#device">${t('All readings')}</a></div>
      <div class="readings" id="readings"></div>
    </section>
    </div>
  </div>`;

  $('#battery-estimate').onclick = editBatteryEstimate;
  const saved = state.prefs.overviewLayout;
  if (Array.isArray(saved?.order) && !saved.order.includes('battery-level') && Array.isArray(saved.hidden) && saved.hidden.includes('charts')) {
    saved.hidden = [...new Set([...saved.hidden, 'battery-level'])];
  }
  const layout = customizeLayout($('#overview-sections'), 'overviewLayout');
  let charts = [];
  let chartsKey = '';
  wireLegend(main);
  const lastF = () => {
    const t = state.today?.points?.at(-1)?.t;
    return t ? fracOf(state.today.date, parseLocal(t)) : null;
  };
  const unZoom = wireZoomBar(main, 'today', lastF);

  function renderGrid() {
    if (!state.today) {
      $('#g-body').textContent = t(state.todayError ? "Couldn't load this day" : 'No readings yet today');
      return;
    }
    $('#g-body').innerHTML = gridPanelHTML(todayGrid(), { isToday: true, zoomGroup: 'today' });
    wireGridPanel($('#g-body'), 'today', () => layout.setVisible('charts', true));
  }

  function update() {
    const live = state.live;
    $('#battery-estimate').hidden = !live;
    if (!live) {
      if (state.liveError) {
        $('#headline').textContent = t("Can't reach the inverter right now");
        $('#g-body').textContent = t(state.todayError ? "Couldn't load this day" : 'No readings yet today');
      }
      return;
    }
    const m = live.metrics;
    $('.view-date').textContent = new Date().toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' });
    const d = describe(m);
    $('#headline').textContent = d.head;
    $('#subline').textContent = d.sub;
    const rt = runtime(m);
    $('#r-soc').innerHTML = isNum(m.batterySoc) ? `${Math.round(m.batterySoc)}<small>%</small>` : '–';
    $('#r-time').textContent = rt?.left
      ? t('Lasts about {d}', { d: rt.leftGen })
      : rt?.full ? t('Full in about {d}', { d: rt.fullGen })
      : m.batterySoc >= 99 ? t('Full') : '';
    $('#battery-estimate').textContent = t(state.devicePrefs.batteryKwh ? 'Edit estimate' : 'Add battery size');
    // Prefer what we read from (or just set on) the inverter, then the reading, then ask once.
    if (state.api.readOnly) {
      $('#r-order').textContent = t('Monitoring only');
    } else {
      const prField = state.settings ? findField(state.settings.fields, /output source priority|output priority/i) : null;
      const pri = prField && state.values[prField.id] !== undefined
        ? labelOf(prField, state.values[prField.id])
        : (live.readings || []).find((r) => /output (source )?priority/i.test(r.title))?.val;
      if (!pri) loadOutputPriority();
      const def = pri && OUTPUT_CHOICES.find((c) => c.re.test(pri));
      $('#r-order').innerHTML = pri
        ? `${esc(def ? t(def.title) : tv(pri))} <a href="#controls">${t('Change')}</a>`
        : state.priorityTried === 'done'
          ? `<a href="#controls">${t('See Controls')}</a>`
          : `<span class="muted">${t('Checking…')}</span>`;
    }

    const gridDown = isNum(m.gridVoltage) && m.gridVoltage < GRID_ON_VOLTS;
    setNode('solar', m.pvPower > TH, valueHTML(m.pvPower), isNum(m.pvVoltage) ? bidi(`${fixed(m.pvVoltage)} V`) : '');
    const gridInfo = [isNum(m.gridVoltage) && `${fixed(m.gridVoltage)} V`, isNum(m.gridFrequency) && `${fixed(m.gridFrequency)} Hz`];
    setNode('grid', Math.abs(m.gridPower) > TH, valueHTML(m.gridPower, { approx: m.gridPowerEstimated }), gridDown ? t('No grid power') : m.gridPower < -TH ? t('Exporting to grid') : bidi(gridInfo.filter(Boolean).join(', ')));
    $('#n-grid').dataset.off = String(gridDown);
    setNode('load', m.loadPower > TH, valueHTML(m.loadPower), isNum(m.loadPercent) ? t('{pct} of capacity', { pct: bidi(`${Math.round(m.loadPercent)}%`) }) : '');
    const bp = m.batteryPower;
    const soc = isNum(m.batterySoc) ? bidi(`${Math.round(m.batterySoc)}%`) : '';
    setNode('battery', Math.abs(bp || 0) > TH, valueHTML(Math.abs(bp ?? NaN)),
      [isNum(bp) && t(bp > TH ? 'Charging' : bp < -TH ? 'Discharging' : 'Resting'), soc].filter(Boolean).join(isRTL() ? '، ' : ', '));
    const bar = $('#bbar');
    bar.parentElement.hidden = !isNum(m.batterySoc);
    bar.style.width = `${Math.max(0, Math.min(100, m.batterySoc || 0))}%`;
    bar.parentElement.classList.toggle('low', (m.batterySoc ?? 100) < 20);
    $('#v-inverter').textContent = m.mode ? prettyMode(m.mode) : '';
    $('#v-inverter').hidden = !m.mode;

    setWire('solar', wireState(m.pvPower));
    setWire('grid', wireState(m.gridPower));
    setWire('load', wireState(m.loadPower));
    setWire('battery', wireState(bp));

    renderToday();
    renderGrid();
    renderReadings(m);
  }

  function renderToday() {
    const pts = state.today?.points || [];
    const box = $('#today');
    const { solar, home, grid, share } = dayEnergy(pts);
    const peakOf = (k) => pts.reduce((best, p) => (isNum(p[k]) && (!best || p[k] > best[k]) ? p : best), null);
    const peak = peakOf('pv'), peakLoad = peakOf('load'), peakGrid = peakOf('grid');
    box.innerHTML = `
      <div><span class="stat-label"><i class="swatch" style="--c:${C.solar}"></i>${t('Solar generation')}</span><span class="stat-value">${kwh(solar)}<small>kWh</small></span><span class="stat-note">${peak && peak.pv > 0 ? t('Peak {p} at {time}', { p: powerText(peak.pv), time: stampTime(peak.t) }) : t(solar === null ? 'Insufficient data' : 'No solar recorded')}</span></div>
      <div><span class="stat-label"><i class="swatch" style="--c:${C.load}"></i>${t('Home use')}</span><span class="stat-value">${kwh(home)}<small>kWh</small></span><span class="stat-note">${peakLoad ? t('Peak {p} at {time}', { p: powerText(peakLoad.load), time: stampTime(peakLoad.t) }) : t(home === null ? 'Insufficient data' : 'Since midnight')}</span></div>
      <div><span class="stat-label"><i class="swatch" style="--c:${C.grid}"></i>${t('From grid')}</span><span class="stat-value">${kwh(grid)}<small>kWh</small></span><span class="stat-note">${peakGrid?.grid > TH ? t(state.api.readOnly ? 'Peak {p}' : 'Peak {p} (estimated)', { p: powerText(peakGrid.grid) }) : t(grid === null ? 'Insufficient data' : state.api.readOnly ? 'Since midnight' : 'Estimated from readings')}</span></div>
      <div><span class="stat-label"><i class="swatch" style="--c:${C.battery}"></i>${t('Self-powered')}</span><span class="stat-value">${share ?? '–'}<small>%</small></span><span class="stat-note">${t(share === null ? 'Insufficient data' : "Of today's use from sun and battery")}</span></div>`;

    const key = `${state.today?.date}:${state.todayError}:${pts.length}:${pts.at(-1)?.t}`;
    if (key === chartsKey) return;
    chartsKey = key;
    charts.forEach((c) => c.destroy());
    charts = [];
    if (!pts.length) {
      $('#c-power').innerHTML = state.todayError
        ? emptyHTML(t("Couldn't load this day"), t('Daily totals and charts are unavailable.'))
        : emptyHTML(t('No readings yet today'), t('The datalogger uploads every few minutes. The chart fills in as data arrives.'));
      $('#c-soc').innerHTML = '';
      return;
    }
    charts.push(lineChart($('#c-power'), {
      date: state.today.date, points: pts, unit: 'W', height: 280, group: 'today', fmt: (v) => powerText(v, { signed: v < 0 }),
      series: powerSeries(), isHidden,
    }));
    charts.push(lineChart($('#c-soc'), {
      date: state.today.date, points: pts, unit: '%', height: 120, group: 'today', fmt: (v) => `${Math.round(v)}%`,
      series: [{ key: 'soc', label: t('Battery'), color: C.battery }],
    }));
  }

  update();
  return {
    update,
    destroy: () => {
      charts.forEach((c) => c.destroy());
      unZoom();
    },
  };
}

function node(kind, name, extra = '') {
  return `<div class="node ${kind}" id="n-${kind}">
    <span class="node-icon">${ICON[kind]}</span>
    <span class="node-name">${name}</span>
    <span class="node-value num" id="v-${kind}">–</span>
    <span class="node-meta" id="m-${kind}"></span>${extra}
  </div>`;
}
function wire(kind, dir) {
  return `<div class="wire ${dir} w-${kind}" id="w-${kind}" aria-hidden="true"><span class="current"></span><span class="arrow">${dir === 'v' ? ICON.down : ICON.right}</span></div>`;
}
function setNode(kind, active, valueHtml, meta) {
  $(`#n-${kind}`).dataset.active = String(Boolean(active));
  $(`#v-${kind}`).innerHTML = valueHtml;
  $(`#m-${kind}`).textContent = meta || '';
}
function setWire(kind, { flow, dur }) {
  const w = $(`#w-${kind}`);
  if (flow) {
    w.dataset.flow = flow;
    w.style.setProperty('--dur', `${dur.toFixed(2)}s`);
  } else delete w.dataset.flow;
}

function renderReadings(m) {
  const st = m.statuses || {};
  const pill = (s) => {
    if (!s) return '–';
    const cls = /fault|lost|error|over|low|under/i.test(s) ? 'warn' : /normal|charging|on/i.test(s) ? 'good' : '';
    return `<span class="pill ${cls}">${esc(tv(s))}</span>`;
  };
  const kv = (k, v) => `<div class="kv"><dt>${k}</dt><dd class="num">${v}</dd></div>`;
  const u = (v, unit, d = 1) => (isNum(v) ? bidi(`${fixed(v, d)} ${unit}`) : '–');
  $('#readings').innerHTML = `
    <section><h3><i class="swatch" style="--c:${C.solar}"></i>${t('Solar')}</h3><dl>
      ${kv(t('Power'), powerText(m.pvPower))}${kv(t('Voltage'), u(m.pvVoltage, 'V'))}${kv(t('Current'), u(m.pvCurrent, 'A'))}${st.pv ? kv(t('Status'), pill(st.pv)) : ''}
    </dl></section>
    <section><h3><i class="swatch" style="--c:${C.battery}"></i>${t('Battery')}</h3><dl>
      ${kv(t('Power'), isNum(m.batteryPower) ? `<span dir="ltr">${powerText(m.batteryPower, { signed: true })}</span>` : '–')}${kv(t('Charge'), isNum(m.batterySoc) ? bidi(`${Math.round(m.batterySoc)}%`) : '–')}${kv(t('Voltage'), u(m.batteryVoltage, 'V'))}
      ${kv(t('Charging current'), u(m.chargeCurrent, 'A', 0))}${kv(t('Discharge current'), u(m.dischargeCurrent, 'A', 0))}${st.battery ? kv(t('Status'), pill(st.battery)) : ''}
    </dl></section>
    <section><h3><i class="swatch" style="--c:${C.grid}"></i>${t('Grid')}</h3><dl>
      ${kv(t(m.gridPowerEstimated ? 'Power (estimated)' : m.gridPower < 0 ? 'Exporting to grid' : 'Power'), powerText(m.gridPower))}${kv(t('Voltage'), u(m.gridVoltage, 'V'))}${kv(t('Frequency'), u(m.gridFrequency, 'Hz'))}${st.mains ? kv(t('Status'), pill(st.mains)) : ''}
    </dl></section>
    <section><h3><i class="swatch" style="--c:${C.load}"></i>${t('Output to home')}</h3><dl>
      ${kv(t('Power'), powerText(m.loadPower))}${kv(t('Apparent power'), isNum(m.loadApparent) ? bidi(`${Math.round(m.loadApparent).toLocaleString('en-US')} VA`) : '–')}${kv(t('Voltage'), u(m.outputVoltage, 'V'))}${kv(t('Frequency'), u(m.outputFrequency, 'Hz'))}
      ${kv(t('Load'), isNum(m.loadPercent) ? bidi(`${Math.round(m.loadPercent)}%`) : '–')}${isNum(m.temperature) ? kv(t('Inverter temperature'), bidi(`${Math.round(m.temperature)} °C`)) : ''}
    </dl></section>`;
}

// ---------------------------------------------------------------- History
function historyViews(period, date, tab = 'history') {
  const reading = `#history-${period === 'day' ? '' : `${period}-`}${date}`;
  const outages = `#history-outages-${period === 'day' ? 'week' : period}-${date}`;
  return `<a class="btn ghost" href="${reading}"${tab === 'history' ? ' aria-current="page"' : ''}>${t('Readings')}</a>
    <a class="btn ghost" href="${outages}"${tab !== 'history' ? ' aria-current="page"' : ''}>${t('Outages')}</a>`;
}

function historySwitcher(period, date, tab = 'history') {
  const periods = [['week', 'Week'], ['month', 'Month']];
  if (tab === 'history') periods.unshift(['day', 'Day']);
  return periods.map(([key, label]) => {
    const href = `#${tab}-${key === 'day' ? '' : `${key}-`}${date}`;
    return `<a class="btn ghost" href="${href}"${key === period ? ' aria-current="page"' : ''}>${t(label)}</a>`;
  }).join('');
}

function History(params) {
  const today = deviceToday();
  const selected = params.get('date');
  let date = calendarDate(selected) && selected <= today ? selected : today;
  const period = params.get('period') || 'day';
  if (period !== 'day') return HistoryRange(period, date, today);
  let charts = [];
  let data = null;
  let token = 0;

  const shift = (n) => {
    const d = parseLocal(`${date}T12:00:00`);
    d.setDate(d.getDate() + n);
    return ymd(d);
  };
  const pretty = (s) => parseLocal(`${s}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: s.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' });

  main.innerHTML = `
  <div class="stack">
    <div class="history-tools">
      <nav id="history-views" class="history-views" aria-label="${t('History views')}"></nav>
      <nav id="history-period" class="history-period" aria-label="${t('History period')}"></nav>
    </div>
    <div class="daybar">
      <div class="daynav">
        <button class="btn icon flip-rtl" type="button" id="h-prev" aria-label="${t('Previous day')}">${ICON.prev}</button>
        <h1 id="h-date" aria-live="polite"></h1>
        <button class="btn icon flip-rtl" type="button" id="h-next" aria-label="${t('Next day')}">${ICON.next}</button>
      </div>
      <div class="daynav">
        <label class="sr-only" for="h-pick">${t('Pick a day')}</label>
        <input class="input" type="date" id="h-pick" max="${today}">
        <button class="btn" type="button" id="h-table" aria-pressed="false">${t('Show table')}</button>
        <button class="btn" type="button" id="h-csv">${ICON.download}${t('Download CSV')}</button>
      </div>
    </div>
    ${layoutControls('Customize history')}
    <div id="h-status" class="muted" role="status" hidden></div>
    <div class="stack" id="history-sections">
    <section class="panel today" id="h-totals" data-layout-section="totals" data-layout-label="Day totals" aria-label="${t('Day totals')}"></section>
    <section class="panel" data-layout-section="power" data-layout-label="Power chart" aria-labelledby="hp-title">
      <div class="panel-head">
        <h2 id="hp-title">${t('Power')}</h2>
        ${legendHTML()}
      </div>
      ${zoomBarHTML('hist')}
      <div id="h-power"></div>
    </section>
    <section class="panel" data-layout-section="battery-level" data-layout-label="Battery level" aria-labelledby="h-soc-title">
      <div class="panel-head"><h2 id="h-soc-title">${t('Battery level')}</h2></div><div id="h-soc"></div>
    </section>
    <section class="panel" data-layout-section="battery-voltage" data-layout-label="Battery voltage" aria-labelledby="h-bv-title">
      <div class="panel-head"><h2 id="h-bv-title">${t('Battery voltage')}</h2></div><div id="h-bv"></div>
    </section>
    <section class="panel" data-layout-section="grid" data-layout-label="Grid power" aria-labelledby="hg-title">
      <div class="panel-head"><h2 id="hg-title">${t('Grid power')}</h2><p>${t("Times use the inverter's clock")}</p></div>
      <div id="hg-body"></div>
    </section>
    <section class="panel" data-layout-section="table" data-layout-label="Readings table" aria-labelledby="htable-title" hidden>
      <div class="panel-head"><h2 id="htable-title">${t('Readings table')}</h2></div><div class="table-wrap" id="h-tbl"></div>
    </section>
    </div>
  </div>`;

  const layout = customizeLayout($('#history-sections'), 'historyDayLayout', { defaultHidden: ['table'], onChange: drawTable });
  wireLegend(main);
  const unZoom = wireZoomBar(main, 'hist', () => {
    const t = data?.points?.at(-1)?.t;
    return t ? fracOf(date, parseLocal(t)) : null;
  });
  $('#h-prev').onclick = () => go(shift(-1));
  $('#h-next').onclick = () => go(shift(1));
  $('#h-pick').onchange = (e) => e.target.value && go(e.target.value);
  $('#h-table').onclick = () => layout.setVisible('table', !layout.isVisible('table'));
  $('#h-csv').onclick = () => {
    if (!data?.points?.length) return toast(t('Nothing to download for this day.'));
    const head = `time,solar_w,home_w,grid_w${state.api.readOnly ? '' : '_estimated'},battery_soc_pct,battery_v,battery_w,grid_v`;
    const rows = data.points.map((p) => [p.t.replace('T', ' '), p.pv, p.load, p.grid, p.soc, p.bv, p.bp, p.gv].map((v) => v ?? '').join(','));
    const blob = new Blob([[head, ...rows].join('\n')], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `inverter-${date}.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  };

  function go(d) {
    if (d > today) return;
    history.replaceState(null, '', `#history-${d}`);
    date = d;
    load();
  }

  async function load() {
    const my = ++token;
    $('#history-views').innerHTML = historyViews('day', date);
    $('#history-period').innerHTML = historySwitcher('day', date);
    $('#h-date').textContent = date === today ? t('Today') : pretty(date);
    $('#h-pick').value = date;
    $('#h-next').disabled = date >= today;
    charts.forEach((chart) => chart.destroy());
    charts = [];
    data = null;
    for (const id of ['#h-totals', '#h-power', '#h-soc', '#h-bv', '#hg-body', '#h-tbl']) $(id).innerHTML = '';
    const status = $('#h-status');
    status.hidden = false;
    status.textContent = t('Loading');
    drawTable();
    try {
      const d = await state.api.day(state.sn, date);
      if (my !== token) return;
      data = d;
    } catch (err) {
      if (my !== token) return;
      status.innerHTML = emptyHTML(t("Couldn't load this day"), err.message, `<button class="btn" type="button" id="h-retry">${t('Try again')}</button>`);
      $('#h-retry').onclick = load;
      return;
    }
    status.hidden = true;
    draw();
  }

  function draw() {
    charts.forEach((c) => c.destroy());
    charts = [];
    const pts = data?.points || [];
    const { solar, home, grid, share } = dayEnergy(pts);
    let peak = null;
    for (const p of pts) if (isNum(p.pv) && (!peak || p.pv > peak.pv)) peak = p;
    const socs = pts.map((p) => p.soc).filter(isNum);
    $('#h-totals').innerHTML = `
      <div><span class="stat-label"><i class="swatch" style="--c:${C.solar}"></i>${t('Solar generation')}</span><span class="stat-value">${kwh(solar)}<small>kWh</small></span><span class="stat-note">${solar === null ? t('Insufficient data') : peak?.pv > 0 ? t('Peak {p} at {time}', { p: powerText(peak.pv), time: stampTime(peak.t) }) : t('No solar recorded')}</span></div>
      <div><span class="stat-label"><i class="swatch" style="--c:${C.load}"></i>${t('Home use')}</span><span class="stat-value">${kwh(home)}<small>kWh</small></span><span class="stat-note">${t('{n} readings', { n: pts.length })}</span></div>
      <div><span class="stat-label"><i class="swatch" style="--c:${C.grid}"></i>${t('From grid')}</span><span class="stat-value">${kwh(grid)}<small>kWh</small></span><span class="stat-note">${t(grid === null ? 'Insufficient data' : state.api.readOnly ? 'Since midnight' : 'Estimated')}</span></div>
      <div><span class="stat-label"><i class="swatch" style="--c:${C.battery}"></i>${t('Battery range')}</span><span class="stat-value" dir="ltr">${socs.length ? `${Math.min(...socs)}–${Math.max(...socs)}` : '–'}<small>%</small></span><span class="stat-note">${share === null ? t('Insufficient data') : t('Self-powered {pct}', { pct: bidi(`${share}%`) })}</span></div>`;
    drawTable();
    const noReadings = `<p class="muted">${t('No readings for this day.')}</p>`;
    $('#h-soc').innerHTML = noReadings;
    $('#h-bv').innerHTML = noReadings;
    if (!pts.length) {
      $('#h-power').innerHTML = emptyHTML(t('No readings for this day'), t('The datalogger may have been offline, or this day is before it was installed.'));
      $('#hg-body').innerHTML = noReadings;
      return;
    }
    charts.push(lineChart($('#h-power'), {
      date, points: pts, unit: 'W', height: 320, group: 'hist', fmt: (v) => powerText(v, { signed: v < 0 }),
      series: powerSeries(), isHidden,
    }));
    const isToday = date === deviceToday();
    const g = isToday && state.today?.date === date ? todayGrid() : { tl: gridTimeline(pts, date, isToday ? deviceNowF(date, pts) : 1), streak: null, nowF: 1 };
    $('#hg-body').innerHTML = gridPanelHTML(g, { isToday, zoomGroup: 'hist' });
    wireGridPanel($('#hg-body'), 'hist', () => layout.setVisible('power', true));
    if (socs.length) charts.push(lineChart($('#h-soc'), {
      date, points: pts, unit: '%', height: 120, group: 'hist', fmt: (v) => `${Math.round(v)}%`,
      series: [{ key: 'soc', label: t('Battery'), color: C.battery }],
    }));
    const bvPts = pts.filter((p) => isNum(p.bv));
    if (bvPts.length) {
      const vs = bvPts.map((p) => p.bv);
      const lo = Math.floor(Math.min(...vs) - 0.5), hi = Math.ceil(Math.max(...vs) + 0.5);
      charts.push(lineChart($('#h-bv'), {
        date, points: bvPts, unit: 'V', height: 120, group: 'hist', yMin: lo, yMax: hi,
        tickFmt: (v) => `${v.toFixed(v % 1 ? 1 : 0)} V`, fmt: (v) => `${v.toFixed(1)} V`,
        series: [{ key: 'bv', label: t('Voltage'), color: C.battery }],
      }));
    }
  }

  function drawTable() {
    const visible = layout.isVisible('table');
    $('#h-table').setAttribute('aria-pressed', String(visible));
    $('#h-table').textContent = t(visible ? 'Hide table' : 'Show table');
    if (!visible || !data) return;
    const pts = data.points;
    $('#h-tbl').innerHTML = pts.length ? `<table><thead><tr><th>${t('Time')}</th><th>${t('Solar')}</th><th>${t('Home')}</th><th>${t(state.api.readOnly ? 'From grid' : 'Grid (est.)')}</th><th>${t('Battery')}</th><th>${t('Battery V')}</th><th>${t('Battery power')}</th></tr></thead><tbody>${pts
      .map((p) => `<tr><td>${stampTime(p.t)}</td><td>${powerText(p.pv)}</td><td>${powerText(p.load)}</td><td>${powerText(p.grid)}</td><td>${isNum(p.soc) ? `${p.soc}%` : '–'}</td><td>${fixed(p.bv)}</td><td dir="ltr">${powerText(p.bp, { signed: true })}</td></tr>`)
      .join('')}</tbody></table>` : `<p class="muted">${t('No readings for this day.')}</p>`;
  }

  load();
  return {
    update() {
      if (date === today && Date.now() - (state.today?.at || 0) < 5000 && state.today) {
        data = state.today;
        draw();
      }
    },
    destroy: () => {
      token++;
      charts.forEach((c) => c.destroy());
      unZoom();
    },
  };
}

function OutageHistory(params) {
  const today = deviceToday();
  const selected = params.get('date');
  const date = calendarDate(selected) && selected <= today ? selected : today;
  return HistoryRange(params.get('period') === 'month' ? 'month' : 'week', date, today, 'history-outages');
}

function HistoryRange(period, date, today, tab = 'history') {
  const { start, nextStart, dates } = historyPeriod(period, date, today);
  const isOutages = tab === 'history-outages';
  const last = dates.at(-1);
  const api = state.api;
  const sn = state.sn;
  const loaded = new Map();
  const controller = new AbortController();
  let loading = false;
  const rangeFormat = new Intl.DateTimeFormat(locale(), { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const outageFormat = new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const number = new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 });
  const formatHours = (hours) => t('{h} h', { h: number.format(hours) });

  main.innerHTML = `
    <div class="stack">
      <div class="history-tools">
        <nav class="history-views" aria-label="${t('History views')}">${historyViews(period, date, tab)}</nav>
        <nav class="history-period" aria-label="${t('History period')}">${historySwitcher(period, date, tab)}</nav>
      </div>
      ${isOutages ? `<h1>${t('Outage history')}</h1>` : ''}
      <div class="daybar">
        <div class="daynav history-dates">
          <a class="btn icon flip-rtl" href="#${tab}-${period}-${shiftDate(start, -1)}" aria-label="${t('Previous period')}">${ICON.prev}</a>
          <${isOutages ? 'h2' : 'h1'}>${rangeFormat.formatRange(calendarDate(start), calendarDate(last))}</${isOutages ? 'h2' : 'h1'}>
          ${nextStart <= today
            ? `<a class="btn icon flip-rtl" href="#${tab}-${period}-${nextStart}" aria-label="${t('Next period')}">${ICON.next}</a>`
            : `<button class="btn icon flip-rtl" type="button" aria-label="${t('Next period')}" disabled>${ICON.next}</button>`}
        </div>
        <label class="daynav">${t('Pick a day')} <input class="input" id="hr-pick" type="date" max="${today}" value="${date}"></label>
      </div>
      ${layoutControls('Customize history')}
      <p id="hr-status" class="muted" role="status"></p>
      <div id="hr-results" class="stack" hidden>
        <section class="panel today${isOutages ? '' : ' summary-pair'}" id="hr-totals" data-layout-section="totals" data-layout-label="Period totals" aria-label="${t('Period totals')}"></section>
        ${isOutages ? `<section class="panel" data-layout-section="outage-list" data-layout-label="Recorded outages" aria-labelledby="hr-outages">
          <div class="panel-head"><h2 id="hr-outages">${t('Recorded outages')}</h2></div>
          <p class="muted history-note">${t('Outage times are estimated from grid readings. Gaps may hide or split outages.')}</p>
          <ul class="outages" id="hr-outage-list"></ul>
        </section>` : `<section class="panel today summary-pair" id="hr-grid" data-layout-section="grid" data-layout-label="Grid availability" aria-label="${t('Grid availability')}"></section>`}
      </div>
    </div>`;

  const results = $('#hr-results');
  customizeLayout(results, isOutages ? 'outageHistoryLayout' : 'historyRangeLayout');
  $('#hr-pick').onchange = (event) => {
    const picked = event.target.value;
    if (calendarDate(picked) && picked <= today) location.hash = `${tab}-${period}-${picked}`;
  };

  function coverage(hours, total) {
    const pct = total > 0 ? Math.min(100, Math.floor(100 * hours / total + 1e-6)) : 0;
    return t('{pct}% coverage', { pct });
  }

  function outageTime(offset) {
    const minutes = Math.round(offset * 1440);
    const day = shiftDate(start, Math.floor(minutes / 1440));
    return `${outageFormat.format(calendarDate(day))} ${timeOfDay((minutes % 1440) / 1440)}`;
  }

  function draw() {
    const lastPoints = loaded.get(last)?.points || [];
    const end = last === today ? deviceNowF(last, lastPoints) : 1;
    const days = dates.map((date) => loaded.get(date) || { date });
    const { energy, timeline, hours } = summarizeHistory(days, end);
    const energyStat = (label, color, totals) => `<div>
      <span class="stat-label"><i class="swatch" style="--c:${color}"></i>${t(label)}</span>
      <span class="stat-value">${totals.hours ? `${kwh(totals.kwh)}<small>kWh</small>` : '–'}</span>
      <span class="stat-note">${coverage(totals.hours, hours)}</span>
    </div>`;
    const gridHours = timeline.on + timeline.off;
    const gridStats = `<div><span class="stat-label">${t('Out|total')}</span><span class="stat-value">${gridHours ? formatHours(timeline.off) : '–'}</span>
      <span class="stat-note">${coverage(gridHours, hours)}</span></div>
      <div><span class="stat-label">${t('No grid data')}</span><span class="stat-value">${formatHours(timeline.unknown)}</span></div>`;
    if (!isOutages) {
      $('#hr-totals').innerHTML = energyStat('Solar generation', C.solar, energy.pv) + energyStat(state.api.readOnly ? 'From grid' : 'From grid (estimated)', C.grid, energy.grid);
      $('#hr-grid').innerHTML = gridStats;
      return;
    }
    $('#hr-totals').innerHTML = `<div><span class="stat-label">${t('Outages|count')}</span><span class="stat-value">${gridHours ? timeline.outages.length : '–'}</span></div>
      <div><span class="stat-label">${t('On|total')}</span><span class="stat-value">${gridHours ? formatHours(timeline.on) : '–'}</span></div>${gridStats}`;
    const outages = Array.from(timeline.outages).reverse().map((outage) => {
      const day = shiftDate(start, Math.floor(outage.from + 1e-9));
      return `<li>
        <span class="when num">${outageTime(outage.from)} – ${outageTime(outage.to)}</span>
        <span class="dur num">${formatHours((outage.to - outage.from) * 24)}</span>
        <a class="linkbtn" href="#history-${day}">${t('View day')}</a>
      </li>`;
    });
    const empty = t(gridHours ? 'No outages recorded in this period.' : 'No grid data for this period.');
    $('#hr-outage-list').innerHTML = outages.join('') || `<li class="none">${empty}</li>`;
  }

  async function load() {
    loading = true;
    const status = $('#hr-status');
    status.hidden = false;
    results.setAttribute('aria-busy', 'true');
    const pending = dates.filter((day) => !loaded.has(day)).reverse();
    let failure;
    for (const day of pending) {
      status.textContent = t('Loading history ({loaded}/{total} days)…', { loaded: loaded.size, total: dates.length });
      try {
        const data = await api.day(sn, day, isOutages ? 'outages' : 'summary');
        if (controller.signal.aborted) return;
        loaded.set(day, data);
      } catch (err) {
        if (controller.signal.aborted) return;
        failure = err;
        if (err.kind === 'network' || err.kind === 'auth' || err.code === 429) break;
      }
    }
    loading = false;
    results.removeAttribute('aria-busy');
    status.hidden = !failure;
    if (failure) {
      const missing = dates.length - loaded.size;
      status.innerHTML = `${t(missing === 1 ? 'Could not load one day.' : 'Could not load {n} days.', { n: missing })} <button type="button" class="btn ghost">${t('Try again')}</button>`;
      status.querySelector('button').onclick = load;
    }
    draw();
    results.hidden = false;
  }

  load();
  return {
    update() {
      if (!loading && state.today?.date === last && loaded.get(last)?.points !== state.today.points) {
        loaded.set(last, state.today);
        draw();
      }
    },
    destroy: () => controller.abort(),
  };
}

// ---------------------------------------------------------------- Controls
const OUTPUT_CHOICES = [
  { re: /sbu/i, title: 'Solar, battery, then grid', desc: 'Gets the most from solar and battery. Grid only steps in when the battery runs low.', path: ['solar', 'battery', 'grid'] },
  { re: /sub/i, title: 'Solar, grid, then battery', desc: 'Solar first, grid fills the gap. The battery is saved for outages.', path: ['solar', 'grid', 'battery'] },
  { re: /sol|pv/i, title: 'Solar first', desc: 'Solar powers the house and the grid fills any gap. The battery is kept for outages.', path: ['solar', 'grid', 'battery'] },
  { re: /util|grid|main|line/i, title: 'Grid first', desc: 'The grid powers the house. Solar goes to charging the battery.', path: ['grid', 'solar', 'battery'] },
];
const CHARGER_CHOICES = [
  { re: /only/i, title: 'Solar only', desc: 'The battery charges from solar only. The grid never charges it.', path: ['solar'] },
  { re: /(solar|pv).*(and|&|same).*(util|main|grid)|(util|main|grid).*(and|&).*(solar|pv)/i, title: 'Solar and grid together', desc: 'Both charge the battery at once for the fastest charge.', path: ['solar', 'grid'] },
  { re: /(solar|pv).*(first|priority)/i, title: 'Solar first', desc: 'Solar charges the battery. The grid helps only when solar is not enough.', path: ['solar', 'grid'] },
  { re: /util|grid|main/i, title: 'Grid first', desc: 'The grid charges the battery, with solar helping.', path: ['grid', 'solar'] },
];
const GROUPS = [
  { re: /^bat|charg|battery|equaliz|cut-?off|comeback|bulk|float/i, name: 'Battery and charging' },
  { re: /^los|output|overload|bypass/i, name: 'Output' },
  { re: /^grd|ac input|grid|utility|mains/i, name: 'Grid input' },
  { re: /^pvs|pv |solar/i, name: 'Solar' },
  { re: /.*/, name: 'System' },
];
const DANGER = /restore|default|clear|reset|factory/i;
const PATH_NAMES = { solar: 'Solar', battery: 'Battery', grid: 'Grid' };
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9.]/g, '');

function findField(fields, re) {
  return fields.find((f) => re.test(f.name) || re.test(f.id));
}

// Map a raw value (option key, option label, or reading text) to an option key.
function toKey(field, raw) {
  if (raw === null || raw === undefined || raw === '' || /not read/i.test(raw)) return null;
  const r = String(raw).trim();
  if (!field.options) return r;
  const opts = field.options;
  let o = opts.find((x) => x.key === r) || opts.find((x) => norm(x.label) === norm(r));
  if (!o) {
    const n = parseFloat(r);
    if (Number.isFinite(n)) o = opts.find((x) => parseFloat(x.label) === n) || opts.find((x) => parseFloat(x.key) === n);
  }
  if (!o) o = opts.find((x) => norm(x.label).includes(norm(r)) || norm(r).includes(norm(x.label)));
  return o ? o.key : null;
}
function labelOf(field, key) {
  if (key === null || key === undefined) return t('Unknown');
  return field.options?.find((o) => o.key === String(key))?.label ?? `${key}${field.unit ? ` ${field.unit}` : ''}`;
}

function seedValuesFromReadings(fields) {
  const readings = state.live?.readings || [];
  for (const f of fields) {
    if (state.values[f.id] !== undefined) continue;
    const r = readings.find((x) => norm(x.title) === norm(f.name));
    if (r) {
      const k = toKey(f, r.val);
      if (k !== null) state.values[f.id] = k;
    }
  }
}

function Controls() {
  const ro = false;
  main.innerHTML = `
  <div class="stack">
    <section class="panel" aria-labelledby="out-title">
      <div class="control-head"><h2 id="out-title">${t('What powers the house')}</h2><span class="now" id="out-now"></span></div>
      <div class="choice-group" role="radiogroup" aria-labelledby="out-title" id="out-choices"><div class="skeleton" style="height:120px"></div></div>
    </section>
    <section class="panel" aria-labelledby="chg-title">
      <div class="control-head"><h2 id="chg-title">${t('What charges the battery')}</h2><span class="now" id="chg-now"></span></div>
      <div class="choice-group" role="radiogroup" aria-labelledby="chg-title" id="chg-choices"><div class="skeleton" style="height:120px"></div></div>
      <div class="cols-2" id="chg-limits" style="margin-top:18px"></div>
    </section>
    <section class="panel" aria-labelledby="all-title">
      <div class="panel-head"><h2 id="all-title">${t('All settings')}</h2><p>${t('Changes go to the inverter through the WatchPower cloud and can take up to a minute.')}</p></div>
      <div class="settings-tools">
        <label class="sr-only" for="s-search">${t('Search settings')}</label>
        <input class="input" id="s-search" type="search" placeholder="${t('Search settings')}">
        <button class="btn" type="button" id="s-read">${ICON.refresh}<span>${t('Read values from inverter')}</span></button>
      </div>
      <div id="s-list"><div class="skeleton" style="height:240px"></div></div>
    </section>
  </div>`;
  const root = main.firstElementChild;
  const { api, sn } = state;
  const active = () => root.isConnected && state.api === api && state.sn === sn;
  let fields = [];
  let reading = false;

  (async () => {
    try {
      const settings = state.settings || await api.settings(sn);
      if (!active()) return;
      state.settings = settings;
      fields = settings.fields;
      seedValuesFromReadings(fields);
      draw();
      // Fetch the two headline values live, one at a time (the datalogger is single-channel).
      for (const re of [/output source priority|output priority/i, /charger source priority|charge source priority|charger priority/i]) {
        if (!active()) return;
        const f = findField(fields, re);
        if (f) await readOne(f, true);
      }
    } catch (err) {
      if (!active()) return;
      $('#s-list').innerHTML = emptyHTML(t("Couldn't load the inverter's settings"), err.message, `<button class="btn" type="button" onclick="location.reload()">${t('Reload')}</button>`);
      $('#out-choices').innerHTML = '';
      $('#chg-choices').innerHTML = '';
    }
  })();

  async function readOne(f, quiet) {
    try {
      const v = await api.settingValue(sn, f.id);
      if (!active()) return;
      const k = toKey(f, v);
      if (k !== null) state.values[f.id] = k;
      draw();
    } catch (err) {
      if (!quiet) throw err;
    }
  }

  $('#s-read').onclick = async (e) => {
    if (reading) return;
    reading = true;
    const btn = e.currentTarget;
    btn.disabled = true;
    const readable = fields.filter((f) => !DANGER.test(f.name));
    let failed = 0;
    for (let i = 0; i < readable.length; i++) {
      if (!active()) return;
      btn.lastChild.textContent = t('Reading {i} of {n}', { i: i + 1, n: readable.length });
      try {
        await readOne(readable[i], false);
      } catch {
        failed++;
      }
    }
    if (!active()) return;
    btn.disabled = false;
    btn.lastChild.textContent = t('Read values from inverter');
    reading = false;
    toast(failed ? t("Read {ok} of {n} settings. The rest didn't answer; try again in a minute.", { ok: readable.length - failed, n: readable.length }) : t('Read all {n} settings from the inverter.', { n: readable.length }), failed ? 'bad' : 'ok');
  };
  $('#s-search').oninput = () => drawList();

  function choiceCards(field, defs, host, nowEl) {
    if (!field) {
      host.innerHTML = `<p class="muted">${t("This inverter doesn't offer this setting through the cloud.")}</p>`;
      return;
    }
    const cur = state.values[field.id];
    nowEl.textContent = cur !== undefined ? t('Now: {v}', { v: tv(labelOf(field, cur)) }) : t('Current value not read yet');
    host.innerHTML = field.options
      .map((o) => {
        const d = defs.find((x) => x.re.test(o.label)) || { title: o.label, desc: '', path: [] };
        const checked = cur === o.key;
        return `<button type="button" class="choice" role="radio" aria-checked="${checked}" data-key="${esc(o.key)}" ${state.pending.has(field.id) ? 'data-pending="true"' : ''} ${ro ? 'disabled' : ''}>
          <span class="choice-title">${esc(d.desc ? t(d.title) : tv(d.title))}</span>
          <span class="choice-desc">${esc(d.desc ? t(d.desc) : '')}</span>
          ${d.path.length ? `<span class="choice-path" aria-label="${esc(t('Order: {list}', { list: d.path.map((p) => t(PATH_NAMES[p])).join(isRTL() ? '، ' : ', ') }))}">${d.path.map((p) => `<i style="--c:${C[p]}" title="${esc(t(PATH_NAMES[p]))}"></i>`).join('')}</span>` : ''}
          <span class="faint" style="font-size:.8125rem">${esc(t('Inverter setting: {v}', { v: o.label }))}</span>
        </button>`;
      })
      .join('');
    host.querySelectorAll('.choice').forEach((b) => {
      b.onclick = () => {
        if (b.getAttribute('aria-checked') === 'true') return;
        const def = defs.find((x) => x.re.test(labelOf(field, b.dataset.key)));
        change(field, b.dataset.key, def?.desc && t(def.desc));
      };
    });
    // Arrow-key navigation inside the radiogroup
    host.onkeydown = (e) => {
      const items = [...host.querySelectorAll('.choice')];
      const i = items.indexOf(document.activeElement);
      if (i < 0 || !['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      items[(i + (/Right|Down/.test(e.key) ? 1 : items.length - 1)) % items.length].focus();
    };
  }

  function selectHTML(f) {
    const cur = state.values[f.id];
    if (!f.options) {
      return `<input class="input" type="text" inputmode="decimal" value="${esc(cur ?? '')}" data-id="${esc(f.id)}" aria-label="${esc(tn(f.name))}" ${ro ? 'disabled' : ''}><button class="btn" type="button" data-apply="${esc(f.id)}" ${ro ? 'disabled' : ''}>${t('Apply')}</button>`;
    }
    const danger = DANGER.test(f.name);
    return `<select class="select" data-id="${esc(f.id)}" aria-label="${esc(tn(f.name))}" ${ro || state.pending.has(f.id) ? 'disabled' : ''}>
      ${cur === undefined || danger ? `<option value="" selected>${t(danger ? 'Choose to run' : 'Not read yet')}</option>` : ''}
      ${f.options.map((o) => `<option value="${esc(o.key)}" ${!danger && o.key === cur ? 'selected' : ''}>${esc(tv(o.label))}</option>`).join('')}
    </select>`;
  }

  function limitRow(f) {
    return `<div class="field"><label for="lim-${esc(f.id)}">${esc(tn(f.name))}</label>${selectHTML(f).replace('<select', `<select id="lim-${esc(f.id)}"`)}</div>`;
  }

  function wireInputs(root) {
    root.querySelectorAll('select[data-id]').forEach((s) => {
      s.onchange = () => {
        const f = fields.find((x) => x.id === s.dataset.id);
        if (s.value === '') return;
        change(f, s.value).finally(() => draw());
      };
    });
    root.querySelectorAll('[data-apply]').forEach((b) => {
      b.onclick = () => {
        const f = fields.find((x) => x.id === b.dataset.apply);
        const v = root.querySelector(`input[data-id="${CSS.escape(f.id)}"]`).value.trim();
        if (!v) return toast(t('Enter a value first.'), 'bad');
        change(f, v);
      };
    });
  }

  function drawList() {
    const q = $('#s-search').value.trim().toLowerCase();
    const list = fields.filter((f) => !q || f.name.toLowerCase().includes(q) || tn(f.name).toLowerCase().includes(q));
    if (!list.length) {
      $('#s-list').innerHTML = emptyHTML(t('No settings match'), t('Nothing is called "{q}". Try a shorter word, like "charge" or "voltage".', { q }));
      return;
    }
    const groups = new Map();
    for (const f of list) {
      const g = GROUPS.find((x) => x.re.test(f.id) || x.re.test(f.name)).name;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(f);
    }
    $('#s-list').innerHTML = [...groups]
      .map(([g, fs]) => `<div class="setting-group"><h3>${esc(t(g))}</h3>${fs
        .map((f) => {
          const cur = state.values[f.id];
          const danger = DANGER.test(f.name);
          return `<div class="setting ${danger ? 'danger' : ''}">
            <div><div class="setting-name" data-danger="${esc(t('Resets data'))}">${esc(tn(f.name))}</div><div class="setting-now">${danger ? t('Runs once when applied') : state.pending.has(f.id) ? t('Sending to inverter…') : cur !== undefined ? esc(t('Now: {v}', { v: tv(labelOf(f, cur)) })) : t('Not read yet')}${f.hint ? `. ${esc(f.hint)}` : ''}</div></div>
            <div class="setting-edit">${selectHTML(f)}</div>
          </div>`;
        })
        .join('')}</div>`)
      .join('');
    wireInputs($('#s-list'));
  }

  function draw() {
    if (!active() || !fields.length) return;
    choiceCards(findField(fields, /output source priority|output priority/i), OUTPUT_CHOICES, $('#out-choices'), $('#out-now'));
    choiceCards(findField(fields, /charger source priority|charge source priority|charger priority/i), CHARGER_CHOICES, $('#chg-choices'), $('#chg-now'));
    const lims = [/max(imum)? total charg/i, /max(imum)? (utility|ac|grid|mains) charg/i].map((re) => findField(fields, re)).filter(Boolean);
    $('#chg-limits').innerHTML = lims.map(limitRow).join('');
    wireInputs($('#chg-limits'));
    drawList();
  }

  async function change(field, key, note) {
    const from = state.values[field.id];
    const danger = DANGER.test(field.name);
    const name = tn(field.name);
    const ok = await confirmDialog({
      title: danger ? t('{name}?', { name }) : t('Change {name}?', { name: getLang() === 'ar' ? name : name.toLowerCase() }),
      body: `
        <p><strong><bdi>${esc(sn)}</bdi></strong> · <bdi>${esc(api.username || t('Home inverter (demo)'))}</bdi></p>
        ${danger ? '' : `<div class="change"><div><small>${t('Now')}</small><strong>${esc(tv(labelOf(field, from)))}</strong></div><span aria-hidden="true" class="flip-rtl">${ICON.right}</span><div><small>${t('New')}</small><strong>${esc(tv(labelOf(field, key)))}</strong></div></div>`}
        ${note ? `<p>${esc(note)}</p>` : ''}
        ${danger ? `<p><strong>${t('This cannot be undone.')}</strong> ${t('The inverter acts on it straight away.')}</p>` : `<p>${t('The inverter usually picks up the change within a minute.')}</p>`}`,
      okText: t(danger ? 'Run it' : 'Apply to inverter'),
      danger,
    });
    if (!ok || !active()) {
      draw();
      return;
    }
    state.pending.add(field.id);
    draw();
    try {
      const res = await api.setSetting(sn, field.id, key);
      if (state.api !== api) return;
      if (!danger) state.values[field.id] = String(key);
      const rb = res.readBack !== null && res.readBack !== undefined ? toKey(field, res.readBack) : null;
      if (!danger && rb !== null && rb !== String(key)) {
        toast(t('Sent. The inverter still reports {v}; it may need a minute to switch.', { v: tv(labelOf(field, rb)) }), 'ok');
      } else {
        toast(danger ? t('{name}: done.', { name }) : t('{name} set to {v}.', { name, v: tv(labelOf(field, key)) }), 'ok');
      }
    } catch (err) {
      if (state.api !== api) return;
      toast(t("{name} wasn't changed. {msg}", { name, msg: err.message }), 'bad');
    } finally {
      if (state.api === api) state.pending.delete(field.id);
      draw();
    }
  }

  return {
    update() {
      if (fields.length) {
        seedValuesFromReadings(fields);
      }
    },
  };
}

// ---------------------------------------------------------------- Device
function Device() {
  const p = state.prefs;
  const radios = (name, labelId, items, cols) =>
    `<div class="choice-group" role="radiogroup" aria-labelledby="${labelId}" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${items
      .map(([v, title, desc, lang]) => `<button type="button" class="choice" role="radio" aria-checked="${p[name] === v}" data-${name}-opt="${v}"${lang ? ` lang="${lang}"` : ''}><span class="choice-title">${title}</span>${desc ? `<span class="choice-desc" dir="ltr">${desc}</span>` : ''}</button>`)
      .join('')}</div>`;
  main.innerHTML = `
  <div class="stack">
    <div class="cols-2">
      <section class="panel" aria-labelledby="dev-title">
        <div class="panel-head"><h2 id="dev-title">${t('Inverter')}</h2></div>
        ${state.api.account ? `<button class="btn" type="button" id="d-pick">${t('Switch inverter')}</button>` : ''}
        <dl id="d-info"></dl>
      </section>
      <section class="panel" aria-labelledby="pref-title">
        <div class="panel-head"><h2 id="pref-title">${t('Preferences')}</h2></div>
        <div class="stack" style="gap:18px">
          <div class="field">
            <span id="p-lang-l" style="font-weight:500">${t('Language')}</span>
            ${radios('lang', 'p-lang-l', [['en', 'English', '', 'en'], ['ar', 'العربية', '', 'ar']], 2)}
          </div>
          <div class="field">
            <span id="p-theme-l" style="font-weight:500">${t('Appearance')}</span>
            ${radios('theme', 'p-theme-l', [['system', t('Match device')], ['light', t('Light')], ['dark', t('Dark')]], 3)}
          </div>
          <div class="field">
            <span id="p-clock-l" style="font-weight:500">${t('Time format')}</span>
            ${radios('clock', 'p-clock-l', [['24', t('24-hour')], ['12', t('12-hour')]].map(([v, title]) => {
              const was = state.prefs.clock;
              setClockFormat(v);
              const ex = timeOfDay(13.75 / 24);
              setClockFormat(was);
              return [v, title, ex];
            }), 2)}
          </div>
          ${state.sn ? `<details class="advanced"><summary>${t('Advanced clock settings')}</summary><form class="field" id="p-reading-clock">
            <label for="p-reading-hours">${t('Reading clock correction (hours)')}</label>
            <div class="clock-correction">
              <input class="input" id="p-reading-hours" type="number" min="-26" max="26" step="0.25" required value="${readingCorrection()}" aria-describedby="p-reading-help">
              <button class="btn" type="submit">${t('Apply')}</button>
            </div>
            <span class="hint" id="p-reading-help">${t('Leave this at 0 to use the inverter’s timezone automatically. A manual correction is saved for the selected inverter in this browser.')}</span>
          </form></details>` : ''}
          <div class="field">
            <label for="p-kwh">${t('Battery size')}</label>
            <div style="display:flex;gap:8px;align-items:center"><input class="input" id="p-kwh" type="number" min="0.5" max="200" step="0.1" inputmode="decimal" style="width:120px" value="${esc(state.devicePrefs.batteryKwh ?? '')}" placeholder="9.6"><span class="muted">kWh</span></div>
            <span class="hint">${t('For example, 48 V × 200 Ah = 9.6 kWh.')}</span>
          </div>
          <div class="field">
            <label for="p-refresh">${t('Check for new data every')}</label>
            <select class="select" id="p-refresh" style="width:180px">
              ${[[30, '30 seconds'], [60, 'minute'], [120, '2 minutes'], [300, '5 minutes']].map(([v, l]) => `<option value="${v}" ${p.refreshSec === v ? 'selected' : ''}>${t(l)}</option>`).join('')}
            </select>
            <span class="hint">${t('The datalogger uploads about every 5 minutes, so faster checks only catch new uploads sooner.')}</span>
          </div>
          <div class="field">
            <span id="p-units-l" style="font-weight:500">${t('Show power as')}</span>
            ${radios('powerUnits', 'p-units-l', [['W', t('Watts'), '3,780 W'], ['kW', t('Kilowatts'), '3.78 kW']], 2)}
          </div>
          <div class="field account">
            <span style="font-weight:500">${t('Account')}</span>
            ${state.api.mode === 'demo'
              ? `<span class="hint">${t('You are exploring with simulated data.')}</span><div><button class="btn primary" type="button" id="p-logout">${t('Sign in to your inverter')}</button></div>`
              : `<span class="hint">${t('Signed in as {u}.', { u: `<strong>${esc(state.api.username)}</strong>` })} ${t(state.api.account.remembered ? 'Your login is saved on this device.' : 'Your login is kept only until you close this tab.')}</span><div class="account-actions"><button type="button" class="btn primary" id="p-add">${t('Add account')}</button><button class="btn" type="button" id="p-logout">${t('Sign out')}</button></div>`}
          </div>
        </div>
      </section>
    </div>
    <section class="panel" aria-labelledby="all-r-title">
      <div class="panel-head"><h2 id="all-r-title">${t('Everything the inverter reports')}</h2>
        <input class="input" type="search" id="r-search" placeholder="${t('Filter readings')}" aria-label="${t('Filter readings')}"></div>
      <div class="table-wrap" id="r-table"></div>
    </section>
  </div>`;

  $('#p-kwh').onchange = (e) => {
    if (!e.target.reportValidity()) return;
    const v = e.target.valueAsNumber;
    state.devicePrefs.batteryKwh = Number.isFinite(v) && v > 0 ? v : null;
    saveInverterPrefs();
    toast(state.devicePrefs.batteryKwh ? t('Battery size saved: {n} kWh.', { n: state.devicePrefs.batteryKwh }) : t('Battery size cleared.'));
  };
  $('#p-refresh').onchange = (e) => {
    p.refreshSec = Number(e.target.value);
    savePrefs();
    schedule();
  };
  $('#p-reading-clock')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const hours = $('#p-reading-hours').valueAsNumber;
    state.devicePrefs.correction = hours;
    saveInverterPrefs();
    setFreshness();
    if (hours === 0) updateReadingClock(state.api, state.sn, state.live?.time);
    toast(t('Reading clock correction saved.'));
  });
  main.querySelectorAll('[data-clock-opt]').forEach((b) => {
    b.onclick = () => {
      p.clock = b.dataset.clockOpt;
      setClockFormat(p.clock);
      savePrefs();
      main.querySelectorAll('[data-clock-opt]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      setFreshness();
      update();
    };
  });
  main.querySelectorAll('[data-lang-opt]').forEach((b) => {
    b.onclick = () => b.dataset.langOpt !== getLang() && switchLang(b.dataset.langOpt);
  });
  main.querySelectorAll('[data-theme-opt]').forEach((b) => {
    b.onclick = () => {
      p.theme = b.dataset.themeOpt;
      savePrefs();
      applyTheme();
      main.querySelectorAll('[data-theme-opt]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    };
  });
  $('#p-logout')?.addEventListener('click', () => signOut());
  main.querySelectorAll('[data-powerUnits-opt]').forEach((b) => {
    b.onclick = () => {
      p.powerUnits = b.getAttribute('data-powerUnits-opt');
      setPowerUnits(p.powerUnits);
      savePrefs();
      main.querySelectorAll('[data-powerUnits-opt]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      update();
    };
  });
  $('#d-pick')?.addEventListener('click', showInverters);
  $('#p-add')?.addEventListener('click', () => addAccount());
  $('#r-search').oninput = () => update();

  function update() {
    const dev = state.live?.device || state.devices.find((d) => d.sn === state.sn) || {};
    const r = state.live?.readings || [];
    const pick = (re) => r.find((x) => re.test(x.title))?.val;
    const rows = [
      ['Name', state.api.mode === 'demo' ? t('Home inverter (demo)') : dev.alias],
      ['Serial number', dev.sn],
      ['Datalogger PN', dev.pn],
      ['Model', pick(/machine type|model/i) && tv(pick(/machine type|model/i))],
      ['Rated power', pick(/(nominal|nonimal|rated) output active power/i) ? `${pick(/(nominal|nonimal|rated) output active power/i)} W` : null],
      ['Battery system', pick(/rated battery voltage/i) ? `${pick(/rated battery voltage/i)} V` : null],
      ['Firmware', [pick(/main cpu/i), pick(/secondary cpu/i)].filter(Boolean).join(' / ') || null],
      ['Device code', dev.devcode],
      ['Inverter clock', state.live?.time ? clockDateTime(parseLocal(state.live.time)) : null],
      ['Last new reading', state.seenAt ? t('{time} on this device', { time: clockTime(new Date(state.seenAt)) }) : null],
      ['Data source', t(state.api.mode === 'demo' ? 'Simulated in this browser' : state.api.readOnly ? 'S-Boost · CHISAGE ESS' : 'WatchPower cloud')],
    ].filter(([, v]) => v !== undefined && v !== null && v !== '');
    $('#d-info').innerHTML = rows.map(([k, v]) => `<div class="kv"><dt>${esc(t(k))}</dt><dd><bdi dir="auto">${esc(v)}</bdi></dd></div>`).join('');

    const q = $('#r-search').value.trim().toLowerCase();
    const list = r.filter((x) => !q || x.title.toLowerCase().includes(q) || tn(x.title).toLowerCase().includes(q));
    $('#r-table').innerHTML = list.length
      ? `<table><thead><tr><th>${t('Reading')}</th><th>${t('Value')}</th></tr></thead><tbody>${list.map((x) => `<tr><td>${esc(tn(x.title))}</td><td class="num">${esc(bidi(`${tv(x.val)}${x.unit ? ` ${x.unit}` : ''}`))}</td></tr>`).join('')}</tbody></table>`
      : emptyHTML(t(r.length ? 'No readings match' : 'No readings yet'), t(r.length ? 'Try a different word.' : 'They appear once the inverter reports.'));
  }
  update();
  return { update };
}

// ---------------------------------------------------------------- login
function renderLogin({ message = '', previous: prev } = {}) {
  document.body.classList.add('signed-out');
  window.scrollTo(0, 0);
  syncTopButtons();
  document.querySelector('.tabs').hidden = true;
  $('#freshness').hidden = true;
  $('#exit-demo').hidden = true;
  $('#deviceSub').hidden = false;
  $('#deviceName').textContent = t('Inverter Console');
  $('#deviceSub').textContent = 'WatchPower · S-Boost';
  document.title = `${t('Sign in')} | ${t('Inverter Console')}`;
  const adding = accounts().length > 0;
  const api = prev?.provider === 'watchpower' && prev.api !== DEFAULT_API ? prev.api : '';
  const label = (key) => `<span data-i18n="${key}">${t(key)}</span>`;
  main.innerHTML = `
    <section class="login panel" aria-labelledby="login-title">
      <div class="login-scene">
        <h2>${label('Home energy monitor')}</h2>
        <p>${label('Track solar production, battery charge and grid outages.')}</p>
      </div>
      <form id="login-form" class="login-card" novalidate>
        <div class="login-head">
          <h1 id="login-title">${label(adding && !prev ? 'Add account' : 'Sign in')}</h1>
        </div>
        <div class="field">
          <label for="l-provider">${label('Monitoring app')}</label>
          <select class="select" id="l-provider">
            <option value="watchpower">WatchPower</option>
            <option value="sboost" ${prev?.provider === 'sboost' ? 'selected' : ''}>S-Boost · CHISAGE ESS</option>
          </select>
        </div>
        <div class="field" id="l-sboost" hidden>
          <label for="l-region">${label('Account region')}</label>
          <select class="select" id="l-region">
            <option value="Asia">${t('Asia')}</option>
            <option value="Europe" ${prev?.api === REGIONS.Europe ? 'selected' : ''}>${t('Europe')}</option>
          </select>
          <span class="hint">${label('Experimental monitoring only. Choose the region used in S-Boost.')}</span>
        </div>
        <div class="field">
          <label for="l-user">${label('Username')}</label>
          <input class="input" id="l-user" name="username" dir="ltr" autocomplete="username" autocapitalize="none" spellcheck="false" required value="${esc(prev?.username || '')}">
        </div>
        <div class="field">
          <label for="l-pw">${label('Password')}</label>
          <div class="pw-wrap">
            <input class="input" id="l-pw" name="password" dir="ltr" type="password" autocomplete="current-password" required>
            <button class="btn ghost pw-toggle" type="button" id="l-show" aria-controls="l-pw" aria-label="${t('Show password')}">${ICON.eye}</button>
          </div>
        </div>
        <label class="check" ${canRemember ? '' : 'hidden'}>
          <input type="checkbox" id="l-remember" ${prev?.remembered !== false ? 'checked' : ''}>
          <span><strong>${label('Remember me on this device')}</strong><span class="hint">${label('Only use this on a private device.')}</span></span>
        </label>
        <details class="advanced" ${api ? 'open' : ''}>
          <summary>${label('Connection settings')}</summary>
          <div class="field">
            <label for="l-api">${label('Cloud address')}</label>
            <input class="input" id="l-api" type="url" dir="ltr" inputmode="url" spellcheck="false" placeholder="${esc(DEFAULT_API)}" value="${esc(api)}">
            <span class="hint">${label('Leave empty unless your account lives on a different WatchPower server.')}</span>
          </div>
        </details>
        <p class="error" id="l-err" role="alert">${esc(message)}</p>
        <div class="netfail" id="l-help" hidden></div>
        <button class="btn primary wide" type="submit" id="l-go">${label('Sign in')}<span class="flip-rtl" aria-hidden="true">${ICON.right}</span></button>
        <div class="or" aria-hidden="true"><span>${label('or')}</span></div>
        <button class="btn wide" type="button" id="l-alt"><span aria-hidden="true">${ICON.inverter}</span>${label(adding ? 'Back to inverters' : 'Explore with demo data')}</button>
        <p class="login-foot">${ICON.lock}${label('Connects directly to the selected cloud.')}</p>
      </form>
    </section>`;
  const user = $('#l-user'), pw = $('#l-pw'), err = $('#l-err'), go = $('#l-go');
  if (matchMedia('(pointer: fine)').matches) (user.value ? pw : user).focus({ preventScroll: true });
  $('#l-show').onclick = (e) => {
    const show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    e.currentTarget.setAttribute('aria-label', t(show ? 'Hide password' : 'Show password'));
    e.currentTarget.classList.toggle('revealed', show);
  };
  const provider = $('#l-provider'), region = $('#l-region'), alt = $('#l-alt');
  function updateProvider() {
    $('#l-sboost').hidden = provider.value !== 'sboost';
    $('#login-form .advanced').hidden = provider.value === 'sboost';
  }
  updateProvider();
  provider.onchange = () => {
    updateProvider();
    pw.value = '';
    err.textContent = '';
    $('#l-help').hidden = true;
  };
  alt.onclick = () => {
    if (adding) {
      if (prev) showInverters();
      else start(resume());
      return;
    }
    setDemo(true);
    start(demo());
  };
  $('#login-form').onsubmit = async (e) => {
    e.preventDefault();
    err.textContent = '';
    if (!user.value.trim()) return (err.textContent = t('Enter your username.')), user.focus();
    if (!pw.value) return (err.textContent = t('Enter your password.')), pw.focus();
    if (go.disabled) return;
    go.disabled = provider.disabled = region.disabled = alt.disabled = $('#langBtn').disabled = true;
    go.setAttribute('aria-busy', 'true');
    const caption = $('span', go);
    caption.textContent = t('Signing in…');
    $('#l-help').hidden = true;
    const slow = setTimeout(() => (caption.textContent = t('Still connecting…')), 6000);
    try {
      const cloud = await signIn({
        provider: provider.value, region: region.value, username: user.value, password: pw.value,
        remember: $('#l-remember').checked, api: $('#l-api').value,
      });
      pw.value = '';
      await start(cloud);
    } catch (ex) {
      err.textContent = ex.message;
      if (ex.kind === 'network' && provider.value === 'watchpower') {
        const help = $('#l-help');
        help.innerHTML = netHelpHTML($('#l-api').value.trim() || DEFAULT_API);
        help.hidden = false;
      }
      go.disabled = provider.disabled = region.disabled = alt.disabled = false;
      go.removeAttribute('aria-busy');
      caption.textContent = t('Sign in');
      (ex.kind === 'auth' && ex.code === 0x0010 ? pw : user).focus();
    } finally {
      $('#langBtn').disabled = false;
      clearTimeout(slow);
    }
  };
}

function netHelpHTML(api) {
  const link = `<a href="${esc(testUrl(api))}" target="_blank" rel="noopener">${t('Test the connection')}</a>`;
  return `<p><strong>${t("Your phone or computer couldn't reach the WatchPower cloud.")}</strong> ${t("It's in Hong Kong, and some networks and VPNs block or stall secure connections to it. Things to try:")}</p>
    <ul>
      <li>${t('Turn off your VPN, or exclude this site from it, then sign in again.')}</li>
      <li>${t('Switch between Wi-Fi and mobile data.')}</li>
      <li>${t('{link}. This opens the cloud in a new tab. If you see a short line of text starting with {code}, this browser can reach it, so try signing in again. If the tab keeps loading or shows an error, something on your network is blocking it.', { link, code: '<code dir="ltr">{"err"</code>' })}</li>
    </ul>`;
}

function showFatal(err, requested) {
  const account = state.api.account;
  const auth = err.kind === 'auth';
  main.innerHTML = `<section class="panel">${emptyHTML(t("Couldn't connect to your inverter"), err.message, `<div class="account-actions"><button class="btn primary" type="button" id="f-retry">${t(auth ? 'Sign in' : 'Try again')}</button><button class="btn" type="button" id="f-pick">${t('Switch inverter')}</button><button class="btn" type="button" id="f-out">${t('Sign out')}</button></div>`)}</section>`;
  $('#f-retry').onclick = () => auth ? addAccount(account, err.message) : start(resume(account.id), requested);
  $('#f-pick').onclick = showInverters;
  $('#f-out').onclick = () => signOut();
  $('#freshness').dataset.state = 'error';
  $('#freshnessText').textContent = t('Offline');
}

// ---------------------------------------------------------------- dialog & toasts
function confirmDialog({ title, body, okText = t('Apply'), danger = false }) {
  const dlg = $('#confirm');
  $('#confirmTitle').textContent = title;
  $('#confirmBody').innerHTML = body;
  const ok = $('#confirmOk');
  ok.textContent = okText;
  ok.className = `btn ${danger ? 'danger' : 'primary'}`;
  dlg.returnValue = '';
  dlg.showModal();
  (danger ? dlg.querySelector('[value="cancel"]') : ok).focus();
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
  });
}

function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${kind === 'bad' ? 'bad' : ''}`;
  el.innerHTML = `${kind === 'bad' ? ICON.alert : ICON.check}<span>${esc(msg)}</span>`;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'bad' ? 7000 : 4000);
}
