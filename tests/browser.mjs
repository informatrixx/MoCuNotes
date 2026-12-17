import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.MOCU_PLAYWRIGHT_MODULE);
const origin = process.env.MOCU_TEST_ORIGIN;
const browser = await chromium.launch({executablePath: process.env.MOCU_CHROMIUM || undefined});

async function checkEventDates(page) {
  const month = (await page.locator('.day:not(.outside) time').first().getAttribute('datetime')).slice(0, 7);
  const dialog = page.getByRole('dialog');
  const start = dialog.getByLabel('Beginn');
  const end = dialog.getByLabel('Enddatum (optional)', {exact: true});
  for (const [title, lastDay, storedEnd, days] of [
    ['Eintägiger Testtermin', '', month + '-06', 1],
    ['Mehrtägiger Testtermin', month + '-07', month + '-08', 3],
  ]) {
    await page.getByRole('button', {name: 'Eintrag', exact: true}).click();
    await dialog.getByLabel('Titel').fill(title);
    await start.fill(month + '-05');
    assert.equal(await end.inputValue(), '');
    assert.equal(await end.getAttribute('required'), null);
    if (lastDay) await end.fill(lastDay);
    const saved = page.waitForResponse((response) =>
      response.request().method() === 'POST' && response.url().endsWith('/entries'));
    await dialog.getByRole('button', {name: 'Speichern', exact: true}).click();
    assert.equal((await (await saved).json()).data.end, storedEnd);
    const inCalendar = page.locator('.month').getByRole('button', {name: title, exact: true});
    await inCalendar.first().waitFor();
    const segments = await inCalendar.evaluateAll((elements) => elements.map((element) => {
      const {gridColumnStart, gridColumnEnd} = element.style;
      return Number(gridColumnEnd) - Number(gridColumnStart);
    }));
    assert.equal(segments.reduce((total, span) => total + span, 0), days);
    const startWeekday = new Date(month + '-05T00:00:00Z').getUTCDay();
    const availableDays = 7 - (startWeekday + 6) % 7;
    assert.deepEqual(segments, days <= availableDays ? [days] : [availableDays, days - availableDays]);
    await inCalendar.first().click();
    assert.equal(await end.inputValue(), lastDay);
    await dialog.getByRole('button', {name: 'Schließen', exact: true}).click();
  }
  await page.getByRole('button', {name: 'Eintrag', exact: true}).click();
  await dialog.getByLabel('Ganztägig').uncheck();
  const timedEnd = dialog.getByLabel('Ende', {exact: true});
  assert.equal(await timedEnd.getAttribute('type'), 'datetime-local');
  assert.notEqual(await timedEnd.getAttribute('required'), null);
  await dialog.getByRole('button', {name: 'Schließen', exact: true}).click();

  const views = page.getByRole('group', {name: 'Kalenderansicht'});
  await views.getByRole('button', {name: 'Liste', exact: true}).click();
  await page.getByRole('heading', {name: 'Terminübersicht'}).waitFor();
  assert.equal(await page.locator('.agenda-full .agenda-item').filter({hasText: 'Mehrtägiger Testtermin'}).count(), 1);
  await views.getByRole('button', {name: 'Woche', exact: true}).click();
  const week = page.getByRole('region', {name: 'Wochenkalender'});
  await week.waitFor();
  assert.equal(await week.locator('.timeline-track').count(), 7);
  await views.getByRole('button', {name: 'Tag', exact: true}).click();
  const day = page.getByRole('region', {name: 'Tageskalender'});
  await day.waitFor();
  assert.equal(await day.locator('.timeline-track').count(), 1);
  await day.getByRole('button', {name: 'Eintägiger Testtermin', exact: true}).waitFor();
  await views.getByRole('button', {name: 'Monat', exact: true}).click();
  await page.locator('.month').waitFor();
}

async function checkRefresh(page, context) {
  const second = await context.newPage();
  await second.goto(origin);
  await page.bringToFront();
  const {csrf, area} = await second.evaluate(async () => ({
    csrf: (await (await fetch('/api/v1/me')).json()).csrf,
    area: (await (await fetch('/api/v1/areas')).json()).items.find(({name}) => name === 'Projekt').id,
  }));
  const endpoint = origin + '/api/v1/areas/' + area + '/entries';
  const headers = {'X-CSRF-Token': csrf};
  async function create(index) {
    const response = await second.request.post(endpoint, {
      headers: {...headers, 'Idempotency-Key': 'browser-sync-' + index},
      data: {type: 'note', title: 'Sync ' + index, data: {labels: ['Synchron']}},
    });
    assert.equal(response.status(), 201);
    return response.json();
  }
  const entries = await Promise.all(Array.from({length: 41}, (_, index) => create(index)));
  const [entry] = entries;
  const query = page.getByRole('searchbox', {name: 'Titel oder Inhalt suchen'});
  await query.fill('Sync');
  await page.getByRole('textbox', {name: 'Label filtern'}).fill('Synchron');
  await page.getByRole('button', {name: 'Suchen', exact: true}).click();
  await page.getByRole('button', {name: 'Weitere Einträge laden'}).click();
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 41);
  await query.fill('Noch nicht angewandt');
  assert.equal((await second.request.post(origin + '/api/v1/areas', {headers, data: {name: 'Sync-Bereich'}})).status(), 201);
  await create(41);

  await page.route('**/api/v1/areas', (route) => route.abort());
  const failed = page.waitForEvent('requestfailed', {predicate: (request) => request.url().endsWith('/api/v1/areas')});
  await page.clock.fastForward(15001);
  await failed;
  assert.equal(await page.locator('.card').count(), 41);
  await page.unroute('**/api/v1/areas');
  await page.clock.fastForward(15001);
  await page.getByRole('button', {name: 'Sync 41', exact: true}).waitFor();
  await page.getByRole('button', {name: 'Sync-Bereich', exact: true}).waitFor();
  assert.equal(await page.locator('.card').count(), 42);
  assert.equal(await query.inputValue(), 'Noch nicht angewandt');
  await create(42);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('button', {name: 'Sync 42', exact: true}).waitFor();

  const entryUrl = endpoint + '/' + entry.id;
  await page.getByRole('button', {name: 'Sync 0', exact: true}).click();
  const editor = page.locator('.card-editing');
  const localTitle = editor.getByRole('textbox', {name: 'Titel'});
  await localTitle.waitFor();
  assert.equal((await second.request.patch(entryUrl, {
    headers: {...headers, 'If-Match': '"' + entry.version + '"'}, data: {title: 'Sync von anderem Tab'},
  })).status(), 200);
  await localTitle.fill('Sync lokaler Entwurf');
  await page.clock.fastForward(801);
  await editor.getByRole('status').getByText('Die Notiz wurde woanders geändert.', {exact: false}).waitFor();
  await page.clock.fastForward(15001);
  assert.equal(await localTitle.inputValue(), 'Sync lokaler Entwurf');
  await editor.getByRole('button', {name: 'Entwurf verwerfen und neu laden'}).click();
  await page.getByRole('button', {name: 'Sync von anderem Tab', exact: true}).waitFor();
  assert.equal((await (await second.request.get(entryUrl)).json()).title, 'Sync von anderem Tab');

  const gate = Promise.withResolvers();
  await page.route(entryUrl, async (route) => {
    if (route.request().method() === 'PATCH' && route.request().postDataJSON().title === 'Sync erster Stand') await gate.promise;
    await route.continue();
  });
  await page.getByRole('button', {name: 'Sync von anderem Tab', exact: true}).click();
  const firstWrite = page.waitForRequest((request) => request.url() === entryUrl && request.method() === 'PATCH');
  await localTitle.fill('Sync erster Stand');
  await page.clock.fastForward(801);
  await firstWrite;
  await localTitle.fill('Sync letzter Stand');
  await page.clock.fastForward(801);
  const lastWrite = page.waitForResponse((response) =>
    response.url() === entryUrl && response.request().method() === 'PATCH' &&
    response.request().postDataJSON().title === 'Sync letzter Stand');
  gate.resolve();
  assert.equal((await lastWrite).status(), 200);
  await editor.getByRole('status').getByText('Gespeichert', {exact: true}).waitFor();
  await editor.getByRole('button', {name: 'Fertig', exact: true}).click();
  await page.getByRole('button', {name: 'Sync letzter Stand', exact: true}).waitFor();
  assert.equal((await (await second.request.get(entryUrl)).json()).title, 'Sync letzter Stand');
  await second.close();
}

try {
  for (const viewport of [{width: 1360, height: 900}, {width: 390, height: 844}, {width: 320, height: 715}]) {
    const context = await browser.newContext({viewport});
    await context.addCookies([{name: 'mocunotes_local', value: process.env.MOCU_TEST_SESSION, url: origin}]);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin);
    await page.getByRole('heading', {name: 'Projekt'}).waitFor();
    const account = page.locator('#account summary');
    await account.click();
    await page.getByRole('button', {name: 'API-Zugänge', exact: true}).click();
    await page.getByRole('dialog', {name: 'API-Zugänge'}).waitFor();
    await page.getByRole('button', {name: 'Schließen', exact: true}).click();
    await page.getByRole('button', {name: 'Eintrag', exact: true}).click();
    const dialog = page.getByRole('dialog');
    const kinds = dialog.getByRole('group', {name: 'Eintragstyp'});
    await kinds.waitFor();
    assert.equal(await kinds.getByRole('radio').count(), 4);
    assert.equal(await kinds.locator('svg').count(), 4);
    await kinds.getByRole('radio', {name: 'Notiz', exact: true}).focus();
    await page.keyboard.press('ArrowRight');
    assert.ok(await kinds.getByRole('radio', {name: 'Aufgabe'}).isChecked());
    await dialog.getByLabel('Fällig am').waitFor();
    await kinds.getByText('Termin', {exact: true}).click();
    await dialog.getByLabel('Beginn').waitFor();
    await kinds.getByText('Geburtstag', {exact: true}).click();
    await dialog.getByLabel('Geburtstag (Monat-Tag)').waitFor();
    await kinds.getByText('Notiz', {exact: true}).click();
    const title = 'Notiz aus Chromium ' + viewport.width;
    await dialog.getByLabel('Titel').fill(title);
    const paragraphs = dialog.getByRole('textbox', {name: 'Textabsatz'});
    const points = dialog.getByRole('textbox', {name: 'Checklistenpunkt'});
    const first = paragraphs.first();
    await first.fill('Einleitung');
    await first.press('Home');
    await first.press('Shift+End');
    await dialog.getByRole('button', {name: 'Fett', exact: true}).click();
    await dialog.getByRole('button', {name: 'Unterstrichen', exact: true}).click();
    await dialog.getByRole('button', {name: 'Textfarbe Rot'}).click();
    assert.equal(await first.locator('.note-color-red u strong').textContent(), 'Einleitung');
    await dialog.getByRole('button', {name: 'Checklistenpunkt hinzufügen'}).click();
    await points.first().fill('Vorbereiten');
    await points.first().press('End');
    await points.first().press('Enter');
    await points.nth(1).fill('Prüfen');
    await points.nth(1).press('End');
    await dialog.getByRole('button', {name: 'Fett', exact: true}).click();
    await page.keyboard.type(' heute');
    assert.equal((await points.nth(1).locator('strong').allTextContents()).join(''), ' heute');
    await dialog.getByRole('checkbox', {name: 'Erledigt', exact: true}).nth(1).check();
    await points.first().focus();
    await dialog.getByRole('button', {name: 'Textabsatz hinzufügen'}).click();
    await paragraphs.nth(1).fill('Details zwischen den Aufgaben');
    await paragraphs.nth(1).press('Control+a');
    await dialog.getByRole('button', {name: 'Kursiv', exact: true}).click();
    assert.equal(await paragraphs.nth(1).locator('em').textContent(), 'Details zwischen den Aufgaben');
    assert.deepEqual(await dialog.locator('.note-line').evaluateAll((rows) => rows.map((row) => row.dataset.kind)),
      ['text', 'check', 'text', 'check']);
    const labelEntry = dialog.getByRole('combobox', {name: 'Neues Label'});
    await labelEntry.focus();
    await dialog.getByRole('option', {name: 'Büro', exact: true}).waitFor();
    await labelEntry.fill('buro');
    await labelEntry.press('ArrowDown');
    await labelEntry.press('Enter');
    await dialog.getByRole('button', {name: 'Label „Büro“ entfernen'}).waitFor();
    await labelEntry.fill('Team, intern');
    await labelEntry.press('Enter');
    await labelEntry.fill('Entfernen');
    await dialog.getByRole('button', {name: 'Label hinzufügen'}).click();
    await dialog.getByRole('button', {name: 'Label „Entfernen“ entfernen'}).click();
    assert.equal(await dialog.getByRole('button', {name: 'Label „Entfernen“ entfernen'}).count(), 0);
    await dialog.locator('.file-drop').evaluate(async target => {
      const transfer = new DataTransfer();
      const canvas = document.createElement('canvas');
      canvas.width = 42;
      canvas.height = 32;
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      transfer.items.add(new File([blob], 'Bild.png', {type: 'image/png'}));
      transfer.items.add(new File(['Anhang'], 'Beispiel.txt', {type: 'text/plain'}));
      target.dispatchEvent(new DragEvent('drop', {dataTransfer: transfer, bubbles: true, cancelable: true}));
    });
    assert.equal(await dialog.locator('.file-row').count(), 2);
    await labelEntry.fill('Beim Speichern');
    const dialogSize = await dialog.evaluate((element) => [element.scrollWidth, element.clientWidth]);
    assert.ok(dialogSize[0] <= dialogSize[1]);
    const save = dialog.getByRole('button', {name: 'Speichern', exact: true});
    const saveTop = (await save.boundingBox()).y;
    await dialog.locator('.entry-form-fields').evaluate((element) => { element.scrollTop = 0; });
    assert.equal((await save.boundingBox()).y, saveTop);
    await save.click();
    await page.getByRole('button', {name: 'Details zu „' + title + '“', exact: true}).click();
    await first.waitFor();
    await dialog.getByRole('link', {name: 'Beispiel.txt'}).waitFor();
    await dialog.getByRole('button', {name: 'Bild ansehen · Bild.png'}).click();
    const viewer = page.locator('.file-viewer');
    await viewer.locator('img').evaluate(img => img.decode());
    const bounds = await viewer.boundingBox();
    assert.equal(bounds.width, 42);
    assert.equal(bounds.height, 32);
    assert.equal(await viewer.getByRole('link', {name: 'Original herunterladen'}).getAttribute('download'), 'Bild.png');
    assert.equal(await viewer.getByRole('link', {name: 'Bild in neuem Tab öffnen'}).getAttribute('target'), '_blank');
    await page.keyboard.press('Escape');
    await viewer.waitFor({state: 'detached'});
    assert.equal(await first.locator('.note-color-red u strong').textContent(), 'Einleitung');
    assert.equal(await paragraphs.nth(1).locator('em').textContent(), 'Details zwischen den Aufgaben');
    assert.ok(await dialog.getByRole('checkbox', {name: 'Erledigt', exact: true}).nth(1).isChecked());
    await dialog.getByRole('button', {name: 'Label „Team, intern“ entfernen'}).waitFor();
    await dialog.getByRole('button', {name: 'Label „Beim Speichern“ entfernen'}).waitFor();
    await dialog.getByLabel('Titel').fill(title + ' geändert');
    await dialog.getByRole('button', {name: 'Speichern', exact: true}).click();
    await page.getByRole('button', {name: title + ' geändert', exact: true}).waitFor();
    const cardId = await page.locator('.card').filter({has: page.getByRole('button', {name: title + ' geändert', exact: true})}).getAttribute('data-id');
    const card = page.locator('.card[data-id="' + cardId + '"]');
    assert.deepEqual(await card.locator('.note-card-body > *').allTextContents(),
      ['Einleitung', 'Vorbereiten', 'Details zwischen den Aufgaben', 'Prüfen heute']);
    const checked = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().includes('/entries/'));
    await card.getByRole('checkbox', {name: 'Vorbereiten'}).check();
    assert.equal((await checked).status(), 200);
    await card.getByRole('button', {name: 'Einleitung'}).click();
    await card.getByRole('textbox', {name: 'Textabsatz'}).first().fill('Einleitung inline');
    await card.getByRole('status').getByText('Gespeichert', {exact: true}).waitFor();
    await card.getByRole('button', {name: 'Fertig', exact: true}).click();
    await card.getByRole('button', {name: 'Einleitung inline'}).waitFor();
    await page.getByRole('button', {name: 'Details zu „Neu“', exact: true}).click();
    assert.equal(await points.first().textContent(), 'Türen schließen');
    await dialog.getByRole('button', {name: 'Schließen', exact: true}).click();

    await page.getByRole('button', {name: 'Eintrag', exact: true}).click();
    const newTitle = dialog.getByLabel('Titel');
    await newTitle.fill('Entwurf verwerfen');
    const titleBounds = await newTitle.boundingBox();
    await page.mouse.move(titleBounds.x + 10, titleBounds.y + 10);
    await page.mouse.down();
    await page.mouse.move(2, 2, {steps: 6});
    await page.mouse.up();
    assert.ok(await dialog.isVisible());
    await page.mouse.click(2, 2);
    await dialog.waitFor({state: 'hidden'});
    await page.getByRole('button', {name: 'Eintrag', exact: true}).click();
    assert.equal(await newTitle.inputValue(), '');
    await page.keyboard.press('Escape');

    await page.getByRole('searchbox', {name: 'Titel oder Inhalt suchen'}).fill(title + ' geändert');
    await page.getByRole('textbox', {name: 'Label filtern'}).clear();
    await page.getByRole('button', {name: 'Suchen', exact: true}).click();
    await page.getByRole('button', {name: 'Neu', exact: true}).waitFor({state: 'hidden'});
    await page.getByRole('navigation', {name: 'Ansichten'}).getByRole('button', {name: 'Kalender'}).click();
    await page.getByRole('heading', {name: 'Agenda'}).waitFor();
    const displayedMonth = await page.locator('#month-title').textContent();
    await page.getByRole('button', {name: 'Nächster Monat'}).click();
    await page.waitForFunction((previous) => document.querySelector('#month-title').textContent !== previous, displayedMonth);
    if (viewport.width === 1360) await checkEventDates(page);
    const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(dimensions[0] <= dimensions[1]);
    assert.deepEqual(errors, []);
    await context.close();
  }
  const syncContext = await browser.newContext();
  await syncContext.addCookies([{name: 'mocunotes_local', value: process.env.MOCU_TEST_SESSION, url: origin}]);
  const syncPage = await syncContext.newPage();
  syncPage.setDefaultTimeout(8000);
  await syncPage.clock.install();
  await syncPage.goto(origin);
  await syncPage.getByRole('heading', {name: 'Projekt'}).waitFor();
  await checkRefresh(syncPage, syncContext);
  await syncContext.close();
  console.log('Chromium Desktop und Mobile erfolgreich.');
} finally {
  await browser.close();
}
