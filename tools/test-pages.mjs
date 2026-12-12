import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = new URL(process.argv[2] || 'http://localhost:8080/');
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });

async function checkWatchPowerClock(gts, reporting, expectedAge) {
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC' });
  try {
    await page.clock.setFixedTime(new Date('2026-06-15T12:04:00Z'));
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    const fixture = {
      authSource: { token: 'fixture', secret: 'fixture', expire: 3600 },
      webQueryDeviceEs: { device: [{ pn: 'logger', sn: 'inverter', devcode: 632, devaddr: 1, pname: 'Home' }] },
      queryPlants: { plant: [{ pid: 2, pname: 'Home' }] },
      queryCollectors: { collector: [{ pn: 'logger', timezone: -18000 }] },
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
    const statusResponse = gts.endsWith('Z')
      ? page.waitForResponse((response) => new URL(response.url()).searchParams.get('action') === 'queryPlantDeviceStatus')
      : null;
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await statusResponse;
    await page.locator('#reading-age').filter({ hasText: expectedAge }).waitFor();
  } finally {
    await page.close();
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
  await page.getByRole('heading', { name: 'Outage history' }).waitFor();
  await page.getByRole('link', { name: 'View day' }).first().waitFor();
  await page.getByRole('link', { name: 'Week', exact: true }).click();
  await page.getByRole('region', { name: 'Period totals' }).waitFor();
  await page.getByRole('link', { name: 'Previous period' }).click();
  await page.getByRole('link', { name: 'View day' }).first().click();
  await page.getByRole('button', { name: 'Show table' }).waitFor();
  assert.deepEqual(errors, []);
  await checkWatchPowerClock('2026-06-15 07:00:00', true, 'Reading 4 min ago');
  await checkWatchPowerClock('2026-06-15T07:00:00Z', true, 'Reading 4 min ago (estimated)');
  await checkWatchPowerClock('2026-06-15T07:00:00Z', false, 'Reading 5 h 4 min ago');
  console.log(`Pages smoke test passed at ${url.href}`);
} finally {
  await browser.close();
}
