import assert from 'node:assert/strict';

// Exercise both browser clients without accounts or hardware, including when
// the same username AND serial appear under two different providers.
export async function checkAccounts(browser, url) {
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC' });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-06-15T12:04:00Z'));
  let release, missing = false, renew = false, refreshes = 0;
  const requests = [];
  await page.route('**/*', async (route) => {
    const req = route.request();
    const { origin, pathname, searchParams: q } = new URL(req.url());
    if (origin === url.origin) return route.continue();
    const reply = (json, status = 200) => route.fulfill({ json, status, headers: { 'access-control-allow-origin': '*' } });
    if (origin === 'https://android.shinemonitor.com') {
      const action = q.get('action');
      const sn = q.get('sn');
      const token = q.get('token');
      if (action === 'authSource' && q.get('usr') === 'wrong') return reply({ err: 16 });
      if (action === 'querySPDeviceLastData' && token === 'other') {
        await new Promise((resolve) => { release = resolve; });
      }
      const data = {
        authSource: { token: q.get('usr'), secret: 'secret', expire: 3600 },
        webQueryDeviceEs: { device: (missing ? ['second'] : ['common', 'second']).map((id) =>
          ({ sn: id, pn: 'test', devalias: token + '-' + id, devcode: 632, devaddr: 1, pid: 1, timezone: 0 })) },
        querySPDeviceLastData: { gts: '2026-06-15 12:00:00', pars: { group: [
          { par: 'PV Input Power', val: token === 'other' ? 999 : sn === 'common' ? 222 : 333, unit: 'W' },
        ] } },
        queryDeviceDataOneDay: { title: [], row: [] },
        queryDeviceCtrlField: { field: [] },
      };
      return reply({ err: data[action] ? 0 : 1, dat: data[action] });
    }
    if (origin !== 'https://euapi.inteless.com') return route.abort();
    requests.push(pathname);
    const ok = (data) => reply({ code: 0, data });
    if (pathname === '/oauth/token') {
      const body = req.postDataJSON();
      if (body.grant_type === 'refresh_token') {
        assert.equal(body.refresh_token, 'refresh');
        refreshes++;
      } else {
        assert.deepEqual(body, { username: 'user', password: 'temporary', source: 's-boost', client_id: 'csp-web', grant_type: 'password' });
      }
      return ok({ access_token: refreshes ? 'renewed' : 'sboost-token', refresh_token: 'refresh', expires_in: 3600 });
    }
    assert.equal(req.method(), 'GET');
    if (renew && req.headers().authorization === 'Bearer sboost-token') return reply({}, 401);
    assert.equal(req.headers().authorization, refreshes ? 'Bearer renewed' : 'Bearer sboost-token');
    const paths = {
      '/api/v1/plants': { total: 1, infos: [{ id: 3, name: 'Roof' }] },
      '/api/v1/plant/3/inverters': { infos: [{ sn: 'common', alias: 'CHISAGE' }] },
      '/api/v1/inverter/common/realtime/input': { pac: 880, pvIV: [{ vpv: 102, ipv: 8.63 }] },
      '/api/v1/inverter/grid/common/realtime': { vip: [{ volt: 230 }], pac: 100, status: 2 },
      '/api/v1/inverter/load/common/realtime': { totalPower: 780 },
      '/api/v1/inverter/battery/common/realtime': { soc: 63, voltage: 51.5, power: 0 },
    };
    if (pathname.endsWith('/day')) {
      const value = pathname.includes('load') ? 780 : ({ ppv: 880, soc: 63, v_bms: 51.5, p_bms: 0, pac: -100, 'v_r,v_s,v_t': 230 })[q.get('column')];
      return ok({ infos: [{ records: ['11:50', '11:55', '12:00'].map((time) => ({ time, value })) }] });
    }
    assert.ok(paths[pathname], pathname);
    return ok(paths[pathname]);
  });

  const click = (selector) => page.locator(selector).click();
  const visible = (selector, hasText) => page.locator(selector).filter({ hasText }).waitFor();
  const switchTo = async (name) => {
    await click('#switch-inverter');
    await page.locator('.inverter-row').filter({ hasText: name }).click();
  };
  const login = async (username, remember = true) => {
    await page.fill('#l-user', username);
    await page.fill('#l-pw', 'temporary');
    await page.locator('#l-remember').setChecked(remember);
    await click('#l-go');
  };
  const add = async () => { await click('#switch-inverter'); await click('#picker-add'); };

  try {
    await page.goto(url.href);
    await login('user');
    await visible('#v-solar', '222');
    await click('[data-tab="device"]');
    await page.fill('#p-kwh', '8');
    await page.locator('#p-kwh').blur();
    await switchTo('user-second');
    await visible('#deviceName', 'user-second');
    assert.equal(await page.inputValue('#p-kwh'), '');
    await page.reload();
    await visible('#deviceName', 'user-second');
    await click('#p-add');
    await login('wrong');
    await visible('#l-err', 'password');
    await click('#l-alt');
    await visible('#deviceName', 'user-second');
    await click('[data-tab="overview"]');
    await visible('#v-solar', '333');
    await add();
    await page.selectOption('#l-provider', 'sboost');
    await page.selectOption('#l-region', 'Europe');
    await login('user');
    await visible('#v-solar', '880');
    await visible('#r-soc', '63');
    await visible('#m-grid', 'Exporting');
    assert.equal(await page.locator('[data-tab="controls"]').isVisible(), false);
    await page.goto(new URL('#controls', url).href);
    await page.waitForURL(new URL('#overview', url).href);
    await click('[data-tab="history"]');
    await click('#h-table');
    await visible('#h-tbl', '780');
    await click('[data-tab="device"]');
    assert.equal(await page.inputValue('#p-kwh'), '');
    await switchTo('user-common');
    await visible('#deviceName', 'user-common');
    assert.equal(await page.inputValue('#p-kwh'), '8');
    assert.equal(await page.locator('[data-tab="controls"]').isVisible(), true);
    await click('[data-tab="overview"]');
    await add();
    await login('other', false);
    await visible('#deviceName', 'other-common');
    renew = true;
    await switchTo('CHISAGE');
    await visible('#v-solar', '880');
    assert.ok(release);
    release();
    await page.waitForLoadState('networkidle');
    assert.equal(refreshes, 1);
    assert.match(await page.textContent('#v-solar'), /880/);
    const [saved, tab] = await page.evaluate(() => [localStorage, sessionStorage].map((s) =>
      Object.keys(s).filter((key) => key.startsWith('wpc.account.')).map((key) => JSON.parse(s[key]))));
    assert.equal(saved.length, 2);
    assert.equal(tab.length, 1);
    assert.equal(tab[0].username, 'other');
    assert.ok(!JSON.stringify([saved, tab]).includes('temporary'));
    assert.equal(saved.find((a) => a.provider === 'sboost').session.token, 'renewed');
    await page.reload();
    await visible('#v-solar', '880');
    await page.setViewportSize({ width: 320, height: 680 });
    await click('#langBtn');
    await click('#switch-inverter');
    assert.equal(await page.locator('.inverter-row').count(), 5);
    assert.equal(await page.locator('#inverters').evaluate((el) => el.scrollWidth <= el.clientWidth), true);
    await click('#picker-close');
    await click('#langBtn');
    await click('[data-tab="device"]');
    await click('#p-logout');
    await visible('#deviceSub', 'WatchPower');
    await click('#switch-inverter');
    assert.equal(await page.locator('.inverter-row').count(), 4);
    await click('#picker-close');
    missing = true;
    await page.reload();
    await visible('#main', 'Inverter unavailable');
    await switchTo('user-second');
    await visible('#deviceName', 'user-second');
    assert.ok(requests.includes('/api/v1/inverter/common/output/day'));

    // A saved single-account install upgrades without losing the selected serial.
    missing = false;
    await page.evaluate(() => {
      sessionStorage.clear();
      localStorage.clear();
      localStorage.setItem('wpc.account', JSON.stringify({ username: 'legacy', pwdHash: 'mock-hash' }));
      localStorage.setItem('wpc.sn', 'second');
      localStorage.setItem('wpc.prefs', JSON.stringify({ batteryKwh: 9, readingCorrections: { second: 3 } }));
    });
    await page.reload();
    await visible('#deviceName', 'legacy-second');
    assert.equal(await page.inputValue('#p-kwh'), '9');
    assert.equal(await page.inputValue('#p-reading-hours'), '3');
    assert.equal(await page.evaluate(() => localStorage.getItem('wpc.account')), null);
    await switchTo('legacy-common');
    await visible('#deviceName', 'legacy-common');
    assert.equal(await page.inputValue('#p-kwh'), '');
    await click('#p-logout');
    await page.locator('#l-user').waitFor();
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('wpc.account.'))), false);
    assert.deepEqual(errors, []);
  } finally {
    release?.();
    await page.close();
  }
}
