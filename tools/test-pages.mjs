import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = new URL(process.argv[2] || 'http://localhost:8080/');
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });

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
  const correction = page.getByRole('spinbutton', { name: 'Reading clock correction (hours)' });
  const apply = page.locator('#p-reading-clock').getByRole('button', { name: 'Apply' });
  await correction.fill('-5');
  await apply.click();
  await page.locator('#freshnessText').filter({ hasText: 'Reading 5 h 4 min ago' }).waitFor();
  await page.reload();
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
  console.log(`Pages smoke test passed at ${url.href}`);
} finally {
  await browser.close();
}
