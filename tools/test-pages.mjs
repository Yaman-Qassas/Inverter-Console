import { checkAccounts } from './test-accounts.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = new URL(process.argv[2] || 'http://localhost:8080/');
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });

async function checkWatchPowerClock(gts, reporting, expectedAge, offset = -18000) {
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC' });
  try {
    page.setDefaultTimeout(10_000);
    await page.clock.setFixedTime(new Date('2026-06-15T12:04:00Z'));
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    const fixture = {
      authSource: { token: 'fixture', secret: 'fixture', expire: 3600 },
      webQueryDeviceEs: { device: [{ pn: 'logger', sn: 'inverter', devcode: 632, devaddr: 1, pname: 'Home' }] },
      queryPlants: { plant: [{ pid: 2, pname: 'Home' }] },
      queryCollectors: { collector: [{ pn: 'logger', timezone: offset }] },
      querySPDeviceLastData: { gts, pars: { gd_: [{ par: 'AC Input Voltage', val: '230', unit: 'V' }] } },
      queryPlantDeviceStatus: { collector: [{ pn: 'logger', device: [{ sn: 'inverter', comStatus: reporting ? 1 : 0 }] }] },
      queryDeviceDataOneDay: { title: [], row: [] },
      queryDeviceCtrlField: { field: [] },
    };
    await page.route('https://android.shinemonitor.com/public/**', async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const action = params.get('action');
      if (action === 'queryCollectors' || action === 'queryPlantDeviceStatus') {
        assert.equal(params.get('plantid'), '2');
        assert.equal(params.get('pn'), 'logger');
      }
      await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { err: fixture[action] ? 0 : 1, dat: fixture[action] } });
    });
    await page.goto(url.href);
    await page.getByLabel('Username').fill('fixture');
    await page.getByLabel('Password', { exact: true }).fill('fixture');
    const statusResponse = gts.endsWith('Z') && offset !== null
      ? page.waitForResponse((response) => new URL(response.url()).searchParams.get('action') === 'queryPlantDeviceStatus')
      : null;
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await statusResponse;
    await page.locator('#reading-age').filter({ hasText: expectedAge }).waitFor();
    if (offset === null) {
      const badge = page.locator('#freshness');
      assert.match(await badge.getAttribute('title'), /Unverified WatchPower age is 5 h 4 min ago/);
      for (const [clock, sample] of [
        ['2026-06-15T12:10:00Z', '2026-06-15T07:05:00Z'],
        ['2026-06-15T12:15:00Z', '2026-06-15T07:10:00Z'],
      ]) {
        fixture.querySPDeviceLastData.gts = sample;
        await page.clock.setFixedTime(new Date(clock));
        await page.locator('#freshness:not([data-state="busy"])').waitFor();
        await Promise.all([
          page.waitForResponse((response) => new URL(response.url()).searchParams.get('action') === 'querySPDeviceLastData'),
          badge.click(),
        ]);
      }
      await page.locator('#reading-age').filter({ hasText: 'Reading 5 min ago (estimated)' }).waitFor();
    }
  } finally {
    await page.close();
  }
}

async function checkMobileTabsAndLayout() {
  const phone = await browser.newPage({
    locale: 'en-US', timezoneId: 'UTC', viewport: { width: 320, height: 800 },
    isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  try {
    phone.setDefaultTimeout(10_000);
    const errors = [];
    phone.on('pageerror', (error) => errors.push(error.stack || error.message));
    await phone.clock.setFixedTime(new Date('2026-06-15T12:04:00Z'));
    await phone.route('**/*', (route) =>
      new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await phone.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await phone.goto(url.href);
    await phone.locator('#l-user').fill('fixture');
    await phone.locator('#l-pw').fill('temporary');
    await phone.locator('#l-remember').uncheck();
    await phone.locator('#langBtn').tap();
    assert.equal(await phone.locator('#l-pw').inputValue(), 'temporary');
    assert.equal(await phone.locator('#l-user').inputValue(), 'fixture');
    assert.equal(await phone.locator('#l-remember').isChecked(), false);
    await phone.getByRole('button', { name: 'إظهار كلمة المرور' }).tap();
    assert.equal(await phone.locator('#l-pw').getAttribute('type'), 'text');
    await phone.locator('#langBtn').tap();
    await phone.getByRole('button', { name: 'Hide password' }).tap();
    await phone.getByRole('button', { name: 'Explore with demo data' }).tap();
    await phone.getByRole('heading', { name: 'Live readings' }).waitFor();
    await phone.locator('#reading-age').waitFor();
    assert.equal(await phone.locator('.wire[data-flow] .current').first().evaluate((el) => getComputedStyle(el).animationName), 'none');
    await phone.locator('.wire[data-flow] .arrow').first().waitFor();
    await phone.locator('#battery-estimate').tap();
    await phone.locator('#estimate-size').fill('10');
    await phone.locator('#estimate-reserve').fill('20');
    assert.match(await phone.locator('.estimate output').textContent(), /8\.00\s+kWh/);
    await phone.getByRole('button', { name: 'Save estimate' }).tap();
    await phone.reload();
    await phone.locator('#battery-estimate').tap();
    assert.equal(await phone.locator('#estimate-size').inputValue(), '10');
    assert.equal(await phone.locator('#estimate-reserve').inputValue(), '20');
    await phone.locator('#estimate-reserve').fill('100');
    await phone.getByRole('button', { name: 'Save estimate' }).tap();
    assert.equal(await phone.locator('.estimate').isVisible(), true);
    await phone.getByRole('button', { name: 'Cancel' }).tap();
    await phone.getByText('Customize overview', { exact: true }).tap();
    const sections = phone.locator('#overview-sections > section');
    await phone.getByRole('button', { name: 'Move Grid power up' }).tap();
    assert.equal(await sections.nth(3).getAttribute('data-layout-section'), 'grid');
    await phone.getByRole('checkbox', { name: 'Live readings' }).uncheck();
    await phone.locator('[data-layout-section="readings"]').waitFor({ state: 'hidden' });
    await phone.getByRole('checkbox', { name: 'Battery level' }).uncheck();
    await phone.locator('#overview-sections [data-layout-section="battery-level"]').waitFor({ state: 'hidden' });
    await phone.locator('#overview-sections [data-layout-section="charts"]').waitFor();
    await phone.reload();
    await sections.first().waitFor();
    assert.equal(await sections.nth(3).getAttribute('data-layout-section'), 'grid');
    await phone.locator('[data-layout-section="readings"]').waitFor({ state: 'hidden' });
    await phone.getByText('Customize overview', { exact: true }).tap();
    await phone.getByRole('button', { name: 'Restore default layout' }).tap();
    assert.equal(await sections.nth(3).getAttribute('data-layout-section'), 'battery-level');
    await phone.locator('[data-layout-section="readings"]').waitFor();

    const links = phone.locator('.tabs a');
    assert.equal(await links.count(), 4);
    await phone.setViewportSize({ width: 320, height: 560 });
    const nav = phone.locator('.tabs');
    const beforeScroll = await nav.boundingBox();
    await phone.evaluate(() => window.scrollTo(0, 480));
    await phone.waitForFunction(() => window.scrollY > 100);
    assert.ok(Math.abs((await nav.boundingBox()).y - beforeScroll.y) < 1, 'mobile tabs stay at the top during scroll');
    for (const lang of ['en', 'ar']) {
      assert.equal(await phone.locator('html').getAttribute('dir'), lang === 'ar' ? 'rtl' : 'ltr');
      for (const tab of ['overview', 'history', 'controls', 'device']) {
        const link = phone.locator(`.tabs a[data-tab="${tab}"]`);
        await link.tap();
        await phone.waitForURL(new URL(`#${tab}`, url).href);
        await phone.locator(`.tabs a[data-tab="${tab}"][aria-current="page"]`).waitFor();
        assert.ok(await links.evaluateAll((items) => items.every((item) => {
          const rect = item.getBoundingClientRect();
          const title = document.querySelector('.brand').getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return rect.height >= 44 && rect.left >= 0 && rect.right <= innerWidth
            && rect.top >= title.bottom && rect.bottom < innerHeight / 2 && hit?.closest('a') === item;
        })), `${lang} ${tab} tabs are visible and tappable under the header`);
        assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${lang} ${tab} fits the viewport`);
        if (tab === 'history') {
          const views = phone.locator('.history-views');
          await views.getByRole('link', { name: lang === 'ar' ? 'الانقطاعات' : 'Outages', exact: true }).tap();
          await phone.getByRole('heading', { name: lang === 'ar' ? 'سجل الانقطاعات' : 'Outage history', exact: true }).waitFor();
          assert.equal(await link.getAttribute('aria-current'), 'page');
          await views.getByRole('link', { name: lang === 'ar' ? 'القراءات' : 'Readings', exact: true }).tap();
          await views.locator('a[aria-current="page"]').filter({ hasText: lang === 'ar' ? 'القراءات' : 'Readings' }).waitFor();
        }
      }
      if (lang === 'en') await phone.locator('#langBtn').tap();
      else {
        await phone.locator('.tabs a[data-tab="history"]').tap();
        await phone.getByRole('heading', { name: 'الاستطاعة', exact: true }).waitFor();
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await phone.close();
  }
}

try {
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC' });
  page.setDefaultTimeout(10_000);
  // Ensure the demo day has readings regardless of when CI runs.
  await page.clock.setFixedTime(new Date('2026-06-15T12:04:00Z'));
  // Keep the test independent of WatchPower and external fonts.
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());

  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.error(error);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      const message = `HTTP ${response.status()} for ${response.url()}`;
      errors.push(message);
      console.error(message);
    }
  });

  const response = await page.goto(url.href);
  assert.ok(response?.ok(), `Could not load ${url.href}`);
  await page.getByRole('button', { name: 'Explore with demo data' }).click();
  await page.getByRole('heading', { name: 'Live readings' }).waitFor();
  await page.locator('#reading-age').filter({ hasText: 'Reading 4 min ago' }).waitFor();

  const cursor = page.locator('#c-power input[type=range]');
  await cursor.focus();
  await cursor.press('ArrowRight');
  assert.equal(await cursor.inputValue(), '1');
  await page.locator('#c-soc .tooltip').waitFor();
  assert.equal(await page.locator('#c-power .tooltip b').textContent(), await page.locator('#c-soc .tooltip b').textContent());
  await cursor.press('Escape');
  await page.locator('#c-soc .tooltip').waitFor({ state: 'hidden' });

  await page.getByRole('link', { name: 'Device', exact: true }).click();
  await page.getByText('Advanced clock settings', { exact: true }).click();
  const correction = page.getByRole('spinbutton', { name: 'Reading clock correction (hours)' });
  const apply = page.locator('#p-reading-clock').getByRole('button', { name: 'Apply' });
  await correction.fill('-5');
  await apply.click();
  await page.locator('#freshnessText').filter({ hasText: 'Reading 5 h 4 min ago' }).waitFor();
  await page.reload();
  await page.getByText('Advanced clock settings', { exact: true }).click();
  await correction.waitFor();
  assert.equal(await correction.inputValue(), '-5');
  await correction.fill('0');
  await apply.click();
  await page.locator('#freshnessText').filter({ hasText: 'Reading 4 min ago' }).waitFor();

  await page.getByRole('link', { name: 'History', exact: true }).click();
  const historySections = page.locator('#history-sections > section');
  const level = page.locator('#history-sections [data-layout-section="battery-level"]');
  const voltage = page.locator('#history-sections [data-layout-section="battery-voltage"]');
  const power = page.locator('#history-sections [data-layout-section="power"]');
  await voltage.locator('svg').waitFor();
  await page.getByText('Customize history', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Battery level' }).uncheck();
  await level.waitFor({ state: 'hidden' });
  await voltage.waitFor();
  await page.getByRole('checkbox', { name: 'Battery voltage' }).uncheck();
  await voltage.waitFor({ state: 'hidden' });
  await power.waitFor();
  await page.getByRole('button', { name: 'Move Grid power up' }).click();
  assert.equal(await historySections.nth(3).getAttribute('data-layout-section'), 'grid');
  await page.reload();
  await power.waitFor();
  assert.equal(await historySections.nth(3).getAttribute('data-layout-section'), 'grid');
  await level.waitFor({ state: 'hidden' });
  await voltage.waitFor({ state: 'hidden' });
  await page.getByText('Customize history', { exact: true }).click();
  await page.getByRole('button', { name: 'Restore default layout' }).click();
  await level.locator('svg').waitFor();
  await voltage.locator('svg').waitFor();
  await page.getByRole('button', { name: 'Show table' }).click();
  await page.locator('tbody tr').first().waitFor();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download CSV' }).click(),
  ]);
  assert.equal(download.suggestedFilename(), 'inverter-2026-06-15.csv');
  assert.equal(await download.failure(), null);

  await page.getByRole('link', { name: 'Month', exact: true }).click();
  await page.getByRole('region', { name: 'Period totals' }).waitFor();
  await page.getByText('Customize history', { exact: true }).click();
  await page.getByRole('button', { name: 'Move Grid availability up' }).click();
  assert.equal(await page.locator('#hr-results > section').first().getAttribute('data-layout-section'), 'grid');
  await page.locator('.history-views').getByRole('link', { name: 'Outages', exact: true }).click();
  await page.getByRole('heading', { name: 'Outage history' }).waitFor();
  assert.equal(await page.locator('.tabs a[data-tab="history"]').getAttribute('aria-current'), 'page');
  await page.getByRole('link', { name: 'View day' }).first().waitFor();
  await page.getByText('Customize history', { exact: true }).click();
  await page.getByRole('button', { name: 'Move Recorded outages up' }).click();
  assert.equal(await page.locator('#hr-results > section').first().getAttribute('data-layout-section'), 'outage-list');
  await page.goto(new URL('#outages-month-2026-06-15', url).href);
  await page.getByRole('heading', { name: 'Outage history' }).waitFor();
  assert.equal(await page.locator('.tabs a[data-tab="history"]').getAttribute('aria-current'), 'page');
  await page.getByRole('link', { name: 'Week', exact: true }).click();
  await page.getByRole('region', { name: 'Period totals' }).waitFor();
  await page.getByRole('link', { name: 'Previous period' }).click();
  await page.getByRole('link', { name: 'View day' }).first().click();
  await page.getByRole('button', { name: 'Hide table' }).waitFor();
  assert.deepEqual(errors, []);
  await checkWatchPowerClock('2026-06-15 07:00:00', true, 'Reading 4 min ago');
  await checkWatchPowerClock('2026-06-15T07:00:00Z', true, 'Reading 4 min ago (estimated)');
  await checkWatchPowerClock('2026-06-15T07:00:00Z', false, 'Reading age unknown');
  await checkWatchPowerClock('2026-06-15T07:00:00Z', false, 'Reading age unknown', null);
  await checkMobileTabsAndLayout();
  await checkAccounts(browser, url);
  console.log(`Pages smoke test passed at ${url.href}`);
} finally {
  await browser.close();
}
