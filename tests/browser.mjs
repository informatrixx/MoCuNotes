import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.MOCU_PLAYWRIGHT_MODULE);
const origin = process.env.MOCU_TEST_ORIGIN;
const browser = await chromium.launch({executablePath: process.env.MOCU_CHROMIUM || undefined});
try {
  for (const viewport of [{width: 1360, height: 900}, {width: 390, height: 844}]) {
    const context = await browser.newContext({viewport});
    await context.addCookies([{name: 'mocunotes_local', value: process.env.MOCU_TEST_SESSION, url: origin}]);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin);
    await page.getByRole('heading', {name: 'Projekt'}).waitFor();
    await page.getByRole('button', {name: '＋ Eintrag'}).click();
    const dialog = page.getByRole('dialog');
    const title = 'Notiz aus Chromium ' + viewport.width;
    await dialog.getByLabel('Titel').fill(title);
    await dialog.getByLabel('Text', {exact: true}).fill('Inhalt für den Browsertest');
    await dialog.getByRole('button', {name: 'Speichern'}).click();
    await page.getByRole('button', {name: title}).click();
    await dialog.getByLabel('Titel').fill(title + ' geändert');
    await dialog.getByRole('button', {name: 'Speichern'}).click();
    await page.getByRole('button', {name: title + ' geändert'}).waitFor();
    await page.getByRole('navigation', {name: 'Ansichten'}).getByRole('button', {name: 'Kalender'}).click();
    await page.getByRole('heading', {name: 'Agenda'}).waitFor();
    const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(dimensions[0] <= dimensions[1]);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('Chromium Desktop und Mobile erfolgreich.');
} finally {
  await browser.close();
}
