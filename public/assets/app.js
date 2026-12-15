const $ = (selector) => document.querySelector(selector);
const state = {
  user: null, areas: [], area: null, view: 'note', offset: null,
  generation: 0, month: new Date(), calendar: '',
};
const views = {note: 'Notiz', task: 'Aufgabe', event: 'Termin', birthday: 'Geburtstag'};
const roleNames = {reader: 'Lesen', editor: 'Bearbeiten', none: 'Kein Zugriff'};

function node(tag, text = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(text, run, className = 'quiet') {
  const element = node('button', text, className);
  element.type = 'button';
  element.addEventListener('click', () => guard(run, element));
  return element;
}

function notice(message) {
  $('#notice').textContent = message;
  clearTimeout(notice.timer);
  notice.timer = setTimeout(() => { $('#notice').textContent = ''; }, 4500);
}

async function guard(run, element) {
  if (element) element.disabled = true;
  try {
    await run();
  } catch (error) {
    if ($('#dialog').open) {
      $('#dialog-error').textContent = error.message;
      $('#dialog-error').hidden = false;
    } else {
      notice(error.message);
    }
  } finally {
    if (element) element.disabled = false;
  }
}

async function api(path, method = 'GET', body, headers = {}) {
  const options = {method, headers: {...headers}, cache: 'no-store'};
  if (method !== 'GET') options.headers['X-CSRF-Token'] = state.user.csrf;
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch('/api/v1/' + path, options);
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || 'Die Anfrage ist fehlgeschlagen');
    error.status = response.status;
    throw error;
  }
  return result;
}

function path(suffix = '', area = state.area) {
  return 'areas/' + area.id + (suffix ? '/' + suffix : '');
}

function input(name, value = '', type = 'text') {
  const element = node('input');
  element.name = name;
  element.type = type;
  if (type === 'checkbox') element.checked = Boolean(value);
  else element.value = value ?? '';
  return element;
}

function select(name, choices, value) {
  const element = node('select');
  element.name = name;
  element.append(...choices.map(([key, title]) => new Option(title, key)));
  if (value !== undefined) element.value = value;
  return element;
}

function field(title, control) {
  const label = node('label');
  if (control.type === 'checkbox') label.append(control, title);
  else label.append(title, control);
  return label;
}

function formWithSubmit(label, run) {
  const form = node('form');
  const submit = node('button', label, 'primary');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    $('#dialog-error').hidden = true;
    guard(() => run(form), submit);
  });
  return {form, submit};
}

function dialog(title, ...content) {
  $('#dialog-title').textContent = title;
  $('#dialog-body').replaceChildren(...content);
  $('#dialog-error').hidden = true;
  if (!$('#dialog').open) $('#dialog').showModal();
}

function closeDialog() {
  $('#dialog').close();
  $('#dialog-body').replaceChildren();
}

function today() {
  return new Intl.DateTimeFormat('sv-SE', {timeZone: state.user.timezone}).format(new Date());
}

function ymd(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function localTime(value, zone) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(value)).replace(' ', 'T');
}

function toInstant(value, zone, prior) {
  if (prior && localTime(prior, zone) === value) return prior;
  const epoch = Date.parse(value + ':00Z');
  if (!Number.isFinite(epoch)) throw new Error('Bitte Datum und Uhrzeit eingeben');
  const candidates = new Set();
  for (const shift of [-36, 0, 36]) {
    const probe = epoch + shift * 3_600_000;
    const offset = Date.parse(localTime(probe, zone) + ':00Z') - probe;
    const candidate = new Date(epoch - offset);
    if (localTime(candidate, zone) === value) candidates.add(candidate.getTime());
  }
  if (!candidates.size) throw new Error('Diese Uhrzeit gibt es wegen der Zeitumstellung nicht');
  return new Date(Math.min(...candidates)).toISOString().replace('.000Z', 'Z');
}

async function loadAreas(preferred) {
  state.areas = (await api('areas')).items;
  state.area = state.areas.find((area) => area.id === preferred) ?? state.areas[0] ?? null;
  renderAreas();
  await render();
}

function renderAreas() {
  $('#no-area').hidden = Boolean(state.area);
  $('#area-content').hidden = !state.area;
  $('#areas').replaceChildren(...state.areas.map((area) => {
    const item = button(area.name, async () => {
      state.area = area;
      state.calendar = '';
      renderAreas();
      await render();
    });
    item.setAttribute('aria-pressed', String(area.id === state.area?.id));
    return item;
  }));
}

function createArea() {
  const {form, submit} = formWithSubmit('Bereich anlegen', async (values) => {
    const area = await api('areas', 'POST', {name: values.elements.name.value});
    state.calendar = '';
    closeDialog();
    await loadAreas(area.id);
  });
  const name = input('name');
  name.required = true;
  name.maxLength = 120;
  form.append(field('Name', name), submit);
  dialog('Neuer Bereich', form);
}

function card(entry, writable) {
  const result = node('article', '', 'card');
  const title = node('h3');
  title.append(button(entry.title, () => editEntry(entry), 'card-title'));
  result.append(title);
  if (entry.data.pinned) result.append(node('small', 'Angeheftet'));
  if (entry.data.text) result.append(node('p', entry.data.text));
  if (entry.data.items?.length) {
    const list = node('ul');
    for (const [index, item] of entry.data.items.entries()) {
      const row = node('li');
      const check = input('item', item.done, 'checkbox');
      check.disabled = !writable || entry.archived;
      const area = state.area;
      check.addEventListener('change', () => guard(async () => {
        try {
          const items = entry.data.items.map((current, position) => position === index ? {...current, done: check.checked} : current);
          await api(path('entries/' + entry.id, area), 'PATCH', {data: {items}}, {'If-Match': '"' + entry.version + '"'});
          await render();
        } catch (error) {
          check.checked = item.done;
          throw error;
        }
      }, check));
      row.append(field(item.text, check));
      list.append(row);
    }
    result.append(list);
  }
  if (entry.type === 'task') {
    const details = [entry.data.done ? 'Erledigt' : 'Offen', entry.data.due].filter(Boolean).join(' · ');
    result.append(node('small', details));
  }
  if (entry.data.labels.length) {
    const tags = node('div', '', 'chips');
    tags.append(...entry.data.labels.map((label) => node('span', label, 'chip')));
    result.append(tags);
  }
  return result;
}

async function render(append = false) {
  const area = state.area;
  if (!area) return;
  const generation = ++state.generation;
  const view = state.view;
  $('#area-title').textContent = area.name;
  $('#new-entry').hidden = area.role === 'reader';
  $('#members').hidden = area.role !== 'owner';
  $('#filters').hidden = view === 'calendar';
  $('#calendar-toolbar').hidden = view !== 'calendar';
  $('#more').hidden = true;
  if (!append) $('#results').replaceChildren(node('p', 'Lädt …', 'muted'));
  for (const item of document.querySelectorAll('#views button')) {
    item.setAttribute('aria-pressed', String(item.dataset.view === view));
  }
  if (view === 'calendar') {
    await renderCalendar(generation, area);
    return;
  }
  const query = new URLSearchParams({
    archived: view === 'archive' ? '1' : '0',
    type: view === 'archive' ? '' : view,
    q: $('#query').value, label: $('#label').value,
    offset: append ? String(state.offset ?? 0) : '0',
  });
  const {items, next_offset: next} = await api(path('entries?' + query, area));
  if (generation !== state.generation) return;
  const container = append ? $('#results .cards') : node('div', '', 'cards');
  container.append(...items.map((entry) => card(entry, area.role !== 'reader')));
  if (!append) {
    $('#results').replaceChildren(items.length ? container : node('p', 'Keine Einträge gefunden.', 'muted'));
  }
  state.offset = next;
  $('#more').hidden = next === null;
}

function calendarDays(month) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  first.setDate(first.getDate() - (first.getDay() + 6) % 7);
  return Array.from({length: 43}, (_, index) => {
    const day = new Date(first);
    day.setDate(day.getDate() + index);
    return day;
  });
}

async function renderCalendar(generation, area) {
  const days = calendarDays(state.month);
  const calendars = (await api(path('calendars', area))).items.filter((calendar) => !calendar.archived);
  if (generation !== state.generation) return;
  const selected = calendars.some((calendar) => calendar.id === state.calendar) ? state.calendar : '';
  const choice = $('#calendar-filter');
  choice.replaceChildren(new Option('Alle Kalender', ''), ...calendars.map((calendar) => new Option(calendar.name, calendar.id)));
  choice.value = selected;
  $('#month-title').textContent = new Intl.DateTimeFormat('de-AT', {month: 'long', year: 'numeric'}).format(state.month);
  const query = new URLSearchParams({from: ymd(days[0]), to: ymd(days[42]), calendar_id: selected});
  const {items} = await api(path('agenda?' + query, area));
  if (generation !== state.generation) return;
  const grid = node('div', '', 'month');
  grid.append(...['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((day) => node('div', day, 'weekday')));
  const currentDate = today();
  days.slice(0, 42).forEach((date, index) => {
    const key = ymd(date);
    const next = ymd(days[index + 1]);
    const cell = node('div', '', 'day');
    cell.classList.toggle('outside', date.getMonth() !== state.month.getMonth());
    cell.classList.toggle('today', key === currentDate);
    cell.append(node('span', String(date.getDate())));
    for (const item of items) {
      const endDay = item.end?.slice(0, 10);
      const endsAtMidnight = item.end?.length === 10 || item.end?.slice(11, 19) === '00:00:00';
      if (item.start.slice(0, 10) === key || (item.start < next && endDay && (endDay > key || (endDay === key && !endsAtMidnight)))) {
        const open = button(item.entry.title, () => editEntry(item.entry));
        open.title = item.entry.title;
        cell.append(open);
      }
    }
    grid.append(cell);
  });
  const monthStart = ymd(new Date(state.month.getFullYear(), state.month.getMonth(), 1));
  const monthEnd = ymd(new Date(state.month.getFullYear(), state.month.getMonth() + 1, 1));
  const agenda = node('section', '', 'agenda');
  agenda.append(node('h3', 'Agenda'));
  const listed = items.filter((item) => item.start.slice(0, 10) < monthEnd
    && (item.start.slice(0, 10) >= monthStart || (item.end && item.end > monthStart)));
  agenda.append(...listed.map((item) => button(
    item.start.replace('T', ' ').slice(0, 16) + ' · ' + item.entry.title, () => editEntry(item.entry),
  )));
  if (!listed.length) agenda.append(node('p', 'Keine Einträge in diesem Monat.', 'muted'));
  $('#results').replaceChildren(grid, agenda);
}

async function editEntry(entry = null) {
  const area = state.area;
  const writable = area.role !== 'reader';
  const calendars = (await api(path('calendars', area))).items;
  const original = entry?.data ?? {};
  const requestId = crypto.randomUUID();
  let type = entry?.type ?? (state.view === 'calendar' ? 'event' : state.view === 'task' ? 'task' : 'note');
  const {form, submit} = formWithSubmit('Speichern', async () => {
    const data = {
      text: text.value, labels: labels.value.split(',').map((label) => label.trim()).filter(Boolean), pinned: pinned.checked,
    };
    const timezone = original.timezone ?? state.user.timezone;
    if (type === 'note') {
      data.format = format.value;
      data.items = [...dynamic.querySelectorAll('.check-row')].map((row) => ({
        text: row.querySelector('input[type="text"]').value.trim(), done: row.querySelector('input[type="checkbox"]').checked,
      })).filter((item) => item.text);
    }
    if (type === 'task') { data.due = due.value || null; data.done = done.checked; }
    if (type === 'event') {
      data.all_day = allDay.checked;
      data.start = data.all_day ? start.value : toInstant(start.value, timezone, original.start);
      data.end = data.all_day ? end.value : toInstant(end.value, timezone, original.end);
      data.timezone = data.all_day ? null : timezone;
    }
    if (type === 'birthday') {
      data.month_day = monthDay.value.trim();
      data.birth_year = birthYear.value ? Number(birthYear.value) : null;
    }
    const body = {type, title: title.value, data};
    if (type === 'event' || type === 'birthday') body.calendar_id = calendar.value;
    if (entry) {
      await api(path('entries/' + entry.id, area), 'PATCH', body, {'If-Match': '"' + entry.version + '"'});
    } else {
      await api(path('entries', area), 'POST', body, {'Idempotency-Key': requestId});
    }
    closeDialog();
    notice('Eintrag gespeichert.');
    if (state.view !== 'archive') state.view = type === 'event' || type === 'birthday' ? 'calendar' : type;
    await render();
  });
  const title = input('title', entry?.title);
  title.required = true;
  title.maxLength = 200;
  const text = node('textarea', original.text ?? '');
  text.rows = 4;
  text.maxLength = 40000;
  const labels = input('labels', original.labels?.join(', '));
  const pinned = input('pinned', original.pinned, 'checkbox');
  const typeSelect = select('type', Object.entries(views), type);
  typeSelect.disabled = Boolean(entry);
  const dynamic = node('div', '', 'stack');
  const calendar = select('calendar', calendars.filter((item) => !item.archived || item.id === entry?.calendar_id)
    .map((item) => [item.id, item.name]), entry?.calendar_id ?? (state.calendar || undefined));
  calendar.required = true;
  const format = select('format', [['text', 'Text'], ['checklist', 'Checkliste']], original.format ?? 'text');
  const due = input('due', original.due, 'date');
  const done = input('done', original.done, 'checkbox');
  const allDay = input('all_day', original.all_day ?? true, 'checkbox');
  const start = input('start');
  const end = input('end');
  start.required = true;
  end.required = true;
  const monthDay = input('month_day', original.month_day);
  monthDay.placeholder = 'MM-TT';
  monthDay.pattern = '[0-9]{2}-[0-9]{2}';
  monthDay.required = true;
  const birthYear = input('birth_year', original.birth_year, 'number');
  birthYear.min = '1';
  birthYear.max = String(new Date().getFullYear());
  const checks = node('div', '', 'stack');
  const addCheck = (item = {text: '', done: false}) => {
    const row = node('div', '', 'toolbar check-row');
    const check = input('done', item.done, 'checkbox');
    check.setAttribute('aria-label', 'Erledigt');
    const label = input('item', item.text);
    label.setAttribute('aria-label', 'Checklistenpunkt');
    row.append(check, label, button('Entfernen', () => row.remove()));
    checks.append(row);
  };
  (original.items ?? []).forEach(addCheck);
  const date = today();
  const tomorrow = new Date(date + 'T12:00:00Z');
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  function timeFields() {
    start.type = end.type = allDay.checked ? 'date' : 'datetime-local';
    const old = entry?.type === 'event' && original.all_day === allDay.checked;
    start.value = allDay.checked ? (old ? original.start : date) : (old ? localTime(original.start, original.timezone) : date + 'T09:00');
    end.value = allDay.checked ? (old ? original.end : tomorrow.toISOString().slice(0, 10))
      : (old ? localTime(original.end, original.timezone) : date + 'T10:00');
  }
  timeFields();
  allDay.addEventListener('change', () => { timeFields(); renderFields(); });
  const renderFields = () => {
    dynamic.replaceChildren();
    if (type === 'note') {
      dynamic.append(field('Format', format));
      if (format.value === 'checklist') dynamic.append(checks, button('Punkt hinzufügen', () => addCheck()));
    }
    if (type === 'task') dynamic.append(field('Fällig am', due), field('Erledigt', done));
    if (type === 'event' || type === 'birthday') dynamic.append(field('Kalender', calendar));
    if (type === 'event') {
      dynamic.append(field('Ganztägig', allDay), field('Beginn', start), field(allDay.checked ? 'Enddatum (exklusiv)' : 'Ende', end));
      if (!allDay.checked) dynamic.append(node('small', original.timezone ?? state.user.timezone));
    }
    if (type === 'birthday') dynamic.append(field('Geburtstag (Monat-Tag)', monthDay), field('Geburtsjahr (optional)', birthYear));
  };
  format.addEventListener('change', renderFields);
  typeSelect.addEventListener('change', () => { type = typeSelect.value; renderFields(); });
  renderFields();
  form.append(field('Typ', typeSelect), field('Titel', title), field('Text', text), field('Labels, kommagetrennt', labels),
    field('Anheften', pinned), dynamic);
  if (writable) {
    const actions = node('div', '', 'toolbar');
    actions.append(submit);
    if (entry) actions.append(button(entry.archived ? 'Wiederherstellen' : 'Archivieren', async () => {
      await api(path('entries/' + entry.id, area), 'PATCH', {archived: !entry.archived}, {'If-Match': '"' + entry.version + '"'});
      closeDialog();
      await render();
    }));
    form.append(actions);
  } else {
    for (const control of form.querySelectorAll('input, textarea, select, button')) control.disabled = true;
  }
  dialog(entry ? views[type] : 'Neuer Eintrag', form);
}

async function showMembers() {
  const area = state.area;
  const {items} = await api(path('members', area));
  const list = node('div', '', 'stack');
  for (const user of items) {
    const row = node('div', '', 'panel');
    const {form, submit} = formWithSubmit('Freigabe speichern', async (values) => {
      await api(path('members/' + user.id, area), 'PUT', {role: values.elements.role.value});
      notice('Freigabe gespeichert.');
    });
    row.append(node('strong', user.name + (user.email ? ' · ' + user.email : '')));
    form.append(field('Zugriff', select('role', Object.entries(roleNames), user.role ?? 'none')), submit);
    row.append(form);
    list.append(row);
  }
  if (!items.length) list.append(node('p', 'Es sind noch keine weiteren Konten freigeschaltet.'));
  dialog('Freigaben · ' + area.name, list);
}

async function showUsers() {
  const {items} = await api('users');
  const list = node('div', '', 'stack');
  for (const user of items) {
    const row = node('div', '', 'panel');
    row.append(node('strong', user.name + (user.email ? ' · ' + user.email : '')),
      node('p', user.active ? 'Freigeschaltet' : 'Gesperrt oder noch nicht freigeschaltet', 'muted'));
    if (user.id !== state.user.id) row.append(button(user.active ? 'Sperren' : 'Freischalten', async () => {
      await api('users/' + user.id, 'PATCH', {active: !user.active});
      await showUsers();
    }));
    list.append(row);
  }
  dialog('MoCuNotes-Zugänge', node('p', 'Ein Konto erscheint nach seiner ersten Anmeldung über Keycloak.'), list);
}

async function showTokens() {
  const {items} = await api('tokens');
  const list = node('div', '', 'stack');
  for (const token of items) {
    const row = node('div', '', 'panel');
    row.append(node('strong', token.name), node('p', (token.can_write ? 'Lesen und schreiben' : 'Lesen')
      + ' · ' + (token.revoked ? 'Widerrufen' : 'Gültig bis ' + token.expires_at.slice(0, 10)), 'muted'));
    if (!token.revoked) row.append(button('Widerrufen', async () => {
      await api('tokens/' + token.id, 'DELETE');
      await showTokens();
    }));
    list.append(row);
  }
  const {form, submit} = formWithSubmit('Token erstellen', async (values) => {
    const token = await api('tokens', 'POST', {name: values.elements.name.value, write: values.elements.write.checked});
    dialog('API-Token', node('p', 'Kopiere den Wert jetzt. Er wird einmalig angezeigt.'),
      node('pre', token.token, 'secret'), button('Zu den API-Zugängen', showTokens));
  });
  const name = input('name');
  name.required = true;
  form.append(field('Bezeichnung', name), field('Schreibzugriff erlauben', input('write', false, 'checkbox')), submit);
  dialog('API-Zugänge', list, form);
}

async function calendarSettings() {
  const area = state.area;
  const writable = area.role !== 'reader';
  const {items} = await api(path('calendars', area));
  const list = node('div', '', 'stack');
  for (const calendar of items) {
    const row = node('div', '', 'panel');
    row.append(node('strong', calendar.name + (calendar.archived ? ' (archiviert)' : '')));
    const actions = node('div', '', 'toolbar');
    const download = node('a', 'ICS exportieren', 'button quiet');
    download.href = '/api/v1/' + path('calendars/' + calendar.id + '/ics', area);
    actions.append(download);
    if (writable) {
      if (!calendar.archived) actions.append(button('ICS importieren', () => importDialog(area, calendar)));
      actions.append(button('Umbenennen', () => {
        const {form, submit} = formWithSubmit('Speichern', async (values) => {
          await api(path('calendars/' + calendar.id, area), 'PATCH', {name: values.elements.name.value}, {'If-Match': '"' + calendar.version + '"'});
          await render();
          await calendarSettings();
        });
        const name = input('name', calendar.name);
        name.required = true;
        name.maxLength = 120;
        form.append(field('Kalendername', name), submit);
        dialog('Kalender umbenennen', form);
      }));
      actions.append(button(calendar.archived ? 'Wiederherstellen' : 'Archivieren', async () => {
        await api(path('calendars/' + calendar.id, area), 'PATCH', {archived: !calendar.archived}, {'If-Match': '"' + calendar.version + '"'});
        await render();
        await calendarSettings();
      }));
    }
    row.append(actions);
    list.append(row);
  }
  if (writable) {
    const {form, submit} = formWithSubmit('Kalender anlegen', async (values) => {
      await api(path('calendars', area), 'POST', {name: values.elements.name.value});
      await render();
      await calendarSettings();
    });
    const name = input('name');
    name.required = true;
    form.append(field('Kalendername', name), submit);
    list.append(form);
  }
  dialog('Kalender · ' + area.name, list);
}

function importDialog(area, calendar) {
  const endpoint = path('calendars/' + calendar.id + '/import', area);
  const file = input('file', '', 'file');
  file.accept = '.ics,text/calendar';
  file.required = true;
  const {form, submit} = formWithSubmit('Vorschau laden', async () => {
    if (file.files[0].size > 1024 * 1024) throw new Error('Die Datei darf höchstens 1 MiB groß sein');
    const ics = await file.files[0].text();
    const {items} = await api(endpoint, 'POST', {ics});
    const result = node('div', '', 'stack');
    for (const item of items) {
      const name = {new: 'Neu', duplicate: 'Vorhanden', skipped: 'Übersprungen'}[item.status];
      result.append(node('div', name + ' · ' + item.title + (item.reason ? ' · ' + item.reason : ''), 'panel'));
    }
    const count = items.filter((item) => item.status === 'new').length;
    if (count) result.append(button(count + ' Einträge importieren', async () => {
      const saved = await api(endpoint, 'POST', {ics, commit: true});
      closeDialog();
      notice(saved.items.filter((item) => item.status === 'imported').length + ' Einträge importiert.');
      await render();
    }, 'primary'));
    else result.append(node('p', 'Keine neuen unterstützten Termine.'));
    dialog('Importvorschau', result);
  });
  form.append(field('Kalenderdatei', file), submit);
  dialog('ICS importieren · ' + calendar.name, form);
}

$('#dialog-close').addEventListener('click', closeDialog);
$('#dialog').addEventListener('close', () => { $('#dialog-body').replaceChildren(); });
$('#new-area').addEventListener('click', createArea);
$('#first-area').addEventListener('click', createArea);
$('#new-entry').addEventListener('click', () => guard(() => editEntry()));
$('#members').addEventListener('click', () => guard(showMembers));
$('#manage-users').addEventListener('click', () => guard(showUsers));
$('#manage-tokens').addEventListener('click', () => guard(showTokens));
$('#calendar-settings').addEventListener('click', () => guard(calendarSettings));
$('#logout').addEventListener('click', () => guard(async () => { await api('logout', 'POST'); location.reload(); }));
$('#more').addEventListener('click', () => guard(() => render(true)));
$('#filters').addEventListener('submit', (event) => { event.preventDefault(); guard(render); });
$('#calendar-filter').addEventListener('change', (event) => { state.calendar = event.target.value; guard(render); });
for (const [selector, shift] of [['#previous-month', -1], ['#next-month', 1]]) {
  $(selector).addEventListener('click', () => {
    state.month = new Date(state.month.getFullYear(), state.month.getMonth() + shift, 1);
    guard(render);
  });
}
$('#views').addEventListener('click', (event) => {
  const view = event.target.closest('button')?.dataset.view;
  if (view) { state.view = view; guard(render); }
});

try {
  state.user = await api('me');
  const [year, month] = today().split('-').map(Number);
  state.month = new Date(year, month - 1, 1);
  $('#account-name').textContent = state.user.name;
  $('#manage-users').hidden = !state.user.admin;
  $('#account').hidden = false;
  $('#workspace').hidden = false;
  await loadAreas();
} catch (error) {
  $('#welcome').hidden = false;
  if (error.status !== 401) $('#welcome-message').textContent = error.message;
}
