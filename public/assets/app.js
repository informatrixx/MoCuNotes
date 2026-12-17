const $ = (selector) => document.querySelector(selector);
const apiBase = new URL('../api/v1/', import.meta.url);
const passwordLink = location.hash.startsWith('#passwort=') ? location.hash.slice('#passwort='.length) : null;
if (passwordLink !== null) history.replaceState(null, '', location.pathname + location.search);
const state = {
  user: null, areas: [], area: null, view: 'note', offset: null,
  generation: 0, calendarDate: '', calendarMode: 'month', calendar: '', csrf: null,
  filters: {q: '', label: ''}, pages: 1, inline: null, writes: 0, activity: 0,
  loading: 0, refreshing: false, calendarKey: null,
};
const views = {note: 'Notiz', task: 'Aufgabe', event: 'Termin', birthday: 'Geburtstag'};
const roleNames = {reader: 'Lesen', editor: 'Bearbeiten', none: 'Kein Zugriff'};
const defaultAreaColor = '#6545af';
let areaIconCatalog;
let areaIcons = new Map();
let areaIconRequest;
const iconPaths = {
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  external: 'M14 4h6v6M20 4 10 14M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5',
  photo: 'M3 4h18v16H3z M3 16l5-5 4 4 3-3 6 6M16 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  clip: 'M21 11 12 20a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8.4-8.4',
  note: 'M6 3.5h8l4 4v13H6z M14 3.5v4h4 M9 12h6 M9 16h6',
  task: 'M5 5h14v14H5z M8.5 12l2.5 2.5 4.5-5',
  event: 'M4.5 6h15v14h-15z M8 4v4 M16 4v4 M4.5 10h15 M8 14h2 M14 14h2',
  birthday: 'M4 13h16v7H4z M4 16c2 0 2-1 4-1s2 1 4 1 2-1 4-1 2 1 4 1 M8 10v3 M12 9v4 M16 10v3 M12 6.5c-1.6-.6-1.6-2 .1-3.5 1.5 1.5 1.5 2.9-.1 3.5',
  checklist: 'M4 6l1.5 1.5L8 5 M11 7h9 M4 12l1.5 1.5L8 11 M11 13h9 M4 18l1.5 1.5L8 17 M11 19h9',
  bullets: 'M5 6h.01 M5 12h.01 M5 18h.01 M10 6h10 M10 12h10 M10 18h10',
  numbers: 'M4 5l1-1v5 M3.5 15a1.5 1.5 0 1 1 2.5 1l-2.5 2.5H7 M11 6h9 M11 16h9',
  plus: 'M12 5v14 M5 12h14',
  close: 'M6 6l12 12 M18 6 6 18',
  'chevron-down': 'm6 9 6 6 6-6',
  'chevron-left': 'm14 6-6 6 6 6',
  'chevron-right': 'm10 6 6 6-6 6',
  user: 'M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1',
  users: 'M14 7.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M4 19v-1a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v1 M16.5 5a3 3 0 0 1 0 5.5 M19 14a4 4 0 0 1 2 3.5V19',
  key: 'M14 11a5 5 0 1 1 5 0l-2 2h-2v2h-3v2h-2v-3z',
  logout: 'M10 5H5v14h5 M10 12h10 M16 8l4 4-4 4',
  folder: 'M3.5 7h6l2 2h9v10h-17z',
  archive: 'M4 5h16v4H4z M6 9v10h12V9 M10 13h4',
  search: 'M15.5 10a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z M14.1 14.1l5 5',
  settings: 'M5 6h14 M5 12h14 M5 18h14 M8 4v4 M15 10v4 M10 16v4',
  pin: 'm9 14-1 6 M6 13l1-2 3-1 1-5-1-2 8 2-2 2-1 5 2 2v2z',
  palette: 'M12 4a8 8 0 1 0 0 16h1.3a1.5 1.5 0 0 0 1-2.6 1.5 1.5 0 0 1 1-2.6H17A3 3 0 0 0 20 12a8 8 0 0 0-8-8z M7.5 11h.01 M10 8h.01 M14 8h.01 M17 11h.01',
};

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

function icon(name, path = iconPaths[name]) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'entry-icon');
  const shape = document.createElementNS(ns, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

function iconButton(name, label, run, className = 'icon-button') {
  const control = button('', run, className);
  control.setAttribute('aria-label', label);
  control.title = label;
  control.append(icon(name));
  return control;
}

function iconChoices(name, legend, choices, selected, onChange) {
  const group = node('fieldset', '', 'entry-choices');
  group.append(node('legend', legend));
  const grid = node('div', '', 'choice-grid');
  for (const [value, title] of Object.entries(choices)) {
    const radio = input(name, value, 'radio');
    radio.checked = value === selected;
    radio.className = 'sr-only';
    radio.addEventListener('change', () => onChange(value));
    const choice = node('label', '', 'entry-choice');
    choice.dataset.option = value;
    const symbol = node('span', '', 'entry-choice-icon');
    symbol.append(icon(value));
    choice.append(radio, symbol, node('span', title));
    grid.append(choice);
  }
  group.append(grid);
  return group;
}

function foldSearch(value) {
  return value.toLocaleLowerCase('de').normalize('NFD').replace(/\p{Diacritic}/gu, '').replaceAll('ß', 'ss');
}

function labelSuggestions(entry, selected, preload, add) {
  const list = node('ul', '', 'label-suggestions');
  list.id = 'entry-label-suggestions';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Bekannte Labels');
  list.hidden = true;
  entry.setAttribute('role', 'combobox');
  entry.setAttribute('aria-autocomplete', 'list');
  entry.setAttribute('aria-controls', list.id);
  entry.setAttribute('aria-expanded', 'false');
  let known = [];
  let matches = [];
  let active = -1;

  function setOpen(open) {
    list.hidden = !open;
    entry.setAttribute('aria-expanded', String(open));
    if (!open) entry.removeAttribute('aria-activedescendant');
  }

  function show(reveal = false) {
    const wasHidden = list.hidden;
    const query = foldSearch(entry.value.trim());
    active = -1;
    matches = known.filter(({name, search}) => !selected.includes(name) && search.includes(query)).slice(0, 8);
    list.replaceChildren(...matches.map(({name}, index) => {
      const option = node('li', name);
      option.id = list.id + '-' + index;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.addEventListener('mousedown', (event) => event.preventDefault());
      option.addEventListener('click', () => guard(() => add(name)));
      return option;
    }));
    entry.removeAttribute('aria-activedescendant');
    setOpen(document.activeElement === entry && matches.length > 0);
    if (reveal && wasHidden && !list.hidden) list.scrollIntoView({block: 'nearest'});
  }

  entry.addEventListener('focus', () => show(true));
  entry.addEventListener('input', () => show(true));
  entry.addEventListener('blur', () => setOpen(false));
  entry.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      guard(() => add(list.hidden ? undefined : matches[active]?.name));
      return;
    }
    if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (list.hidden) show();
    if (list.hidden) return;
    event.preventDefault();
    const direction = event.key === 'ArrowDown' ? 1 : -1;
    if (active >= 0) list.children[active].setAttribute('aria-selected', 'false');
    active = active < 0 && direction < 0 ? matches.length - 1 : (active + direction + matches.length) % matches.length;
    const option = list.children[active];
    option.setAttribute('aria-selected', 'true');
    entry.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({block: 'nearest'});
  });
  preload.then((items) => {
    known = items.sort((a, b) => a.localeCompare(b, 'de')).map((name) => ({name, search: foldSearch(name)}));
    show(true);
  });
  return {list, show};
}

function labelEditor(initial, writable, preload) {
  const values = [...initial];
  const group = node('fieldset', '', 'label-editor');
  const box = node('div', '', 'label-box');
  // Keep the suggestion list from collapsing and moving a button during a click.
  box.addEventListener('mousedown', event => {
    if (event.target.closest('button')) event.preventDefault();
  });
  const badges = node('div', '', 'chips');
  const entry = input('label');
  entry.setAttribute('aria-label', 'Neues Label');
  entry.placeholder = 'Label eingeben';
  const add = (input = entry.value) => {
    const value = input.trim();
    if (!value) return;
    if (!values.includes(value)) {
      if ([...value].length > 40) throw new Error('Ein Label darf höchstens 40 Zeichen haben.');
      if (values.length >= 20) throw new Error('Es sind höchstens 20 Labels möglich.');
      values.push(value);
      renderBadges();
    }
    entry.value = '';
    suggestions?.show();
  };
  const renderBadges = () => {
    badges.hidden = values.length === 0;
    badges.replaceChildren(...values.map((value, index) => {
      const badge = node('span', value, 'chip chip-editable');
      if (writable) badge.append(iconButton('close', 'Label „' + value + '“ entfernen', () => {
        values.splice(index, 1);
        renderBadges();
        entry.focus();
        suggestions?.show();
      }, 'chip-remove'));
      return badge;
    }));
  };
  renderBadges();
  box.append(badges);
  group.append(node('legend', 'Labels'), box);
  const suggestions = writable ? labelSuggestions(entry, values, preload, add) : null;
  if (writable) {
    const controls = node('div', '', 'label-controls');
    controls.append(entry, iconButton('plus', 'Label hinzufügen', () => {
      add();
      entry.focus();
    }));
    box.append(controls);
    group.append(suggestions.list);
  } else {
    group.hidden = values.length === 0;
  }
  return {element: group, values, add};
}

const noteColors = {violet: 'Violett', blue: 'Blau', green: 'Grün', red: 'Rot'};
const noteMarks = ['bold', 'italic', 'underline'];
const listTags = {bullet: 'ul', number: 'ol'};
const blockLabels = {text: 'Textabsatz', check: 'Checklistenpunkt', bullet: 'Aufzählungspunkt', number: 'Nummerierter Punkt'};

function noteBlocks(data) {
  if (data.blocks) return data.blocks;
  const blocks = [];
  if (data.text) blocks.push({kind: 'text', runs: [{text: data.text}]});
  for (const item of data.items ?? []) {
    blocks.push({kind: 'check', done: item.done, runs: [{text: item.text}]});
  }
  return blocks;
}

function richText(container, runs) {
  container.replaceChildren(...runs.map(({text, bold, italic, underline, color}) => {
    let content = document.createTextNode(text);
    for (const [marked, tag] of [[bold, 'strong'], [italic, 'em'], [underline, 'u']]) {
      if (!marked) continue;
      const mark = node(tag);
      mark.append(content);
      content = mark;
    }
    if (Object.hasOwn(noteColors, color)) {
      const shade = node('span', '', 'note-color-' + color);
      shade.append(content);
      content = shade;
    }
    return content;
  }));
}

function readRuns(editable) {
  const runs = [];
  function read(part, marks) {
    if (part.nodeType === Node.TEXT_NODE) {
      if (!part.data) return;
      const last = runs.at(-1);
      const same = last && [...noteMarks, 'color'].every((mark) => last[mark] === marks[mark]);
      if (same) last.text += part.data;
      else runs.push({text: part.data, ...marks});
      return;
    }
    if (part.nodeType !== Node.ELEMENT_NODE) return;
    const next = {...marks};
    if (part.matches('b, strong')) next.bold = true;
    if (part.matches('i, em')) next.italic = true;
    if (part.matches('u')) next.underline = true;
    for (const color of Object.keys(noteColors)) {
      if (part.classList.contains('note-color-' + color)) next.color = color;
    }
    for (const child of part.childNodes) read(child, next);
  }
  for (const child of editable.childNodes) read(child, {});
  return runs;
}

function sliceRuns(runs, start, end = Infinity) {
  let offset = 0;
  const pieces = [];
  for (const run of runs) {
    const next = offset + run.text.length;
    if (start < next && end > offset) {
      pieces.push({...run, text: run.text.slice(Math.max(start - offset, 0), end - offset)});
    }
    offset = next;
  }
  return pieces;
}

function lengthOf(runs) {
  return runs.reduce((length, run) => length + run.text.length, 0);
}

function selectionOffsets(editable) {
  const selection = document.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!editable.contains(range.startContainer) || !editable.contains(range.endContainer)) return null;
  const prefix = document.createRange();
  prefix.selectNodeContents(editable);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  return {start, end: start + range.toString().length};
}

function selectOffsets(editable, {start, end}) {
  const range = document.createRange();
  const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT);
  let length = 0;
  let startSet = false;
  range.selectNodeContents(editable);
  for (let part = walker.nextNode(); part; part = walker.nextNode()) {
    const next = length + part.data.length;
    if (!startSet && start <= next) {
      range.setStart(part, start - length);
      startSet = true;
    }
    if (end <= next) {
      range.setEnd(part, end - length);
      break;
    }
    length = next;
  }
  if (!startSet) range.collapse(false);
  editable.focus();
  document.getSelection().removeAllRanges();
  document.getSelection().addRange(range);
}

function inlineNoteEditor(data, writable, changed = () => {}) {
  const panel = node('div', '', 'entry-editor inline-note-editor');
  const rows = node('div', '', 'note-lines');
  const tools = node('div', '', 'note-tools');
  tools.setAttribute('role', 'group');
  tools.setAttribute('aria-label', 'Textformatierung');
  let active;
  let saved = {start: 0, end: 0};
  let typing = null;
  const controls = [];
  const textBox = (row) => row.querySelector('.note-editable');

  function selectedRuns() {
    if (!active) return [];
    const runs = readRuns(textBox(active));
    const {start, end} = saved;
    if (start === end && typing) return [typing];
    if (start === end) return sliceRuns(runs, Math.max(0, start - 1), Math.max(1, start));
    return sliceRuns(runs, start, end);
  }

  function updateTools() {
    const selection = selectedRuns();
    for (const {control, mark, value} of controls) {
      control.setAttribute('aria-pressed', String(selection.length > 0
        ? selection.every((run) => (run[mark] ?? null) === value)
        : value === null));
    }
  }

  function remember(row) {
    const offsets = selectionOffsets(textBox(row));
    if (!offsets) return;
    if (row !== active || offsets.start !== saved.start || offsets.end !== saved.end) typing = null;
    active = row;
    saved = offsets;
    updateTools();
  }

  function restore(row, start, end = start) {
    active = row;
    saved = {start, end};
    selectOffsets(textBox(row), saved);
    row.dataset.empty = String(readRuns(textBox(row)).length === 0);
    updateTools();
  }

  function setFormat(mark, value) {
    const row = active ?? rows.firstElementChild;
    const editable = textBox(row);
    const runs = readRuns(editable);
    const selected = selectedRuns();
    const nextValue = selected.length && selected.every((run) => (run[mark] ?? null) === value) ? null : value;
    const {start, end} = saved;
    if (start === end) {
      typing = Object.fromEntries([...noteMarks, 'color'].filter((key) => selected[0]?.[key])
        .map((key) => [key, selected[0][key]]));
      if (nextValue === null) delete typing[mark];
      else typing[mark] = nextValue;
    } else {
      richText(editable, [
        ...sliceRuns(runs, 0, start),
        ...selected.map((run) => ({...run, [mark]: nextValue})),
        ...sliceRuns(runs, end),
      ]);
    }
    restore(row, start, end);
    if (start !== end) changed();
  }

  function insertText(row, text) {
    remember(row);
    const editable = textBox(row);
    const runs = readRuns(editable);
    const {start, end} = saved;
    const style = typing ?? selectedRuns()[0] ?? {};
    richText(editable, [...sliceRuns(runs, 0, start), {...style, text}, ...sliceRuns(runs, end)]);
    restore(row, start + text.length);
    changed();
  }

  function split(row) {
    remember(row);
    const editable = textBox(row);
    const runs = readRuns(editable);
    if (listTags[row.dataset.kind] && !runs.some(({text}) => text.trim())) {
      const paragraph = line({kind: 'text', runs: []});
      row.replaceWith(paragraph);
      typing = null;
      renumber();
      restore(paragraph, 0);
      changed();
      return;
    }
    const right = sliceRuns(runs, saved.end);
    if (rows.children.length >= 300 || (row.dataset.kind === 'check' && rows.querySelectorAll('.note-line-check').length >= 100)) {
      throw new Error('Die Notiz hat die maximale Anzahl an Abschnitten erreicht.');
    }
    richText(editable, sliceRuns(runs, 0, saved.start));
    row.dataset.empty = String(readRuns(editable).length === 0);
    insertLine(row.dataset.kind, row, right);
  }

  function line(block) {
    const check = block.kind === 'check';
    const row = node('div', '', check ? 'note-line note-line-check' : 'note-line');
    row.dataset.kind = block.kind;
    row.dataset.empty = String(!block.runs.length);
    const editable = node('div', '', 'note-editable');
    editable.setAttribute('contenteditable', String(writable));
    editable.setAttribute('role', 'textbox');
    editable.setAttribute('aria-multiline', 'true');
    editable.setAttribute('aria-label', blockLabels[block.kind]);
    if (!writable) editable.setAttribute('aria-readonly', 'true');
    editable.dataset.placeholder = block.kind === 'text' ? 'Hier schreiben …' : blockLabels[block.kind];
    richText(editable, block.runs);
    if (check) {
      const done = input('done', block.done, 'checkbox');
      done.setAttribute('aria-label', 'Erledigt');
      done.disabled = !writable;
      done.addEventListener('change', changed);
      row.append(done);
    } else if (listTags[block.kind]) {
      const marker = node('span', block.kind === 'bullet' ? '•' : '', 'note-marker');
      marker.setAttribute('aria-hidden', 'true');
      row.append(marker);
    }
    row.append(editable);
    if (!writable) return row;
    row.append(iconButton('close', 'Abschnitt entfernen', () => {
      const neighbor = row.previousElementSibling ?? row.nextElementSibling;
      row.remove();
      renumber();
      if (neighbor) {
        typing = null;
        restore(neighbor, lengthOf(readRuns(textBox(neighbor))));
        changed();
      } else {
        insertLine('text');
      }
    }, 'icon-button note-remove'));
    editable.addEventListener('focus', () => {
      if (active !== row) {
        active = row;
        saved = {start: 0, end: 0};
        typing = null;
      }
      remember(row);
    });
    for (const event of ['pointerup', 'keyup', 'focusout']) {
      editable.addEventListener(event, () => remember(row));
    }
    editable.addEventListener('input', (event) => {
      row.dataset.empty = String(readRuns(editable).length === 0);
      remember(row);
      if (!event.isComposing) changed();
    });
    editable.addEventListener('compositionend', changed);
    editable.addEventListener('keydown', (event) => {
      const shortcut = {b: 'bold', i: 'italic', u: 'underline'}[event.key.toLowerCase()];
      if (shortcut && (event.ctrlKey || event.metaKey) && !event.altKey && !event.isComposing) {
        event.preventDefault();
        remember(row);
        setFormat(shortcut, true);
      }
    });
    editable.addEventListener('beforeinput', (event) => {
      if (event.isComposing) return;
      if (event.inputType === 'insertParagraph') {
        event.preventDefault();
        guard(() => split(row));
      } else if (event.inputType === 'insertLineBreak') {
        event.preventDefault();
        insertText(row, '\n');
      } else if (event.inputType === 'insertText' && typing && event.data !== null) {
        event.preventDefault();
        insertText(row, event.data);
      }
    });
    editable.addEventListener('paste', (event) => {
      event.preventDefault();
      const text = event.clipboardData?.getData('text/plain');
      if (text) insertText(row, text.replace(/\r\n?/g, '\n'));
    });
    editable.addEventListener('drop', (event) => event.preventDefault());
    return row;
  }

  function renumber() {
    let number = 0;
    for (const row of rows.children) {
      if (row.dataset.kind === 'number') row.querySelector('.note-marker').textContent = ++number + '.';
      else number = 0;
    }
  }

  function insertLine(kind, after = active, runs = []) {
    if (rows.children.length >= 300 || (kind === 'check' && rows.querySelectorAll('.note-line-check').length >= 100)) {
      throw new Error('Die Notiz hat die maximale Anzahl an Abschnitten erreicht.');
    }
    const row = line({kind, runs});
    if (listTags[kind] && rows.children.length === 1 && after?.dataset.kind === 'text' && after.dataset.empty === 'true') {
      after.replaceWith(row);
    } else if (after) after.after(row);
    else rows.append(row);
    typing = null;
    renumber();
    restore(row, 0);
    changed();
  }

  const blocks = noteBlocks(data);
  rows.append(...(blocks.length ? blocks : [{kind: 'text', runs: []}]).map(line));
  renumber();
  // Keep the text selection when a formatting button is clicked.
  tools.addEventListener('mousedown', (event) => {
    if (event.target.closest('button')) event.preventDefault();
  });
  const appearance = node('div', '', 'note-format-buttons');
  for (const [mark, label, glyph] of [
    ['bold', 'Fett', 'F'], ['italic', 'Kursiv', 'K'], ['underline', 'Unterstrichen', 'U'],
  ]) {
    const control = button(glyph, () => setFormat(mark, true), 'note-tool note-tool-' + mark);
    control.title = label;
    control.setAttribute('aria-label', label);
    controls.push({control, mark, value: true});
    appearance.append(control);
  }
  const palette = node('div', '', 'note-palette');
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', 'Textfarbe');
  for (const [value, name] of [[null, 'Standard'], ...Object.entries(noteColors)]) {
    const control = button('', () => setFormat('color', value), 'note-tool note-color-' + (value ?? 'default'));
    control.append(node('span', '', 'note-swatch'));
    control.title = 'Textfarbe ' + name;
    control.setAttribute('aria-label', control.title);
    controls.push({control, mark: 'color', value});
    palette.append(control);
  }
  appearance.append(palette);
  const additions = node('div', '', 'note-insert-buttons');
  for (const [kind, caption, symbol] of [
    ['text', 'Absatz', 'plus'], ['check', 'Checkpunkt', 'checklist'],
    ['bullet', 'Aufzählung', 'bullets'], ['number', 'Nummerierung', 'numbers'],
  ]) {
    const add = button(caption, () => insertLine(kind), 'note-insert');
    add.title = blockLabels[kind] + ' hinzufügen';
    add.setAttribute('aria-label', add.title);
    add.prepend(icon(symbol));
    additions.append(add);
  }
  tools.append(appearance, additions);
  if (writable) panel.append(tools);
  panel.append(rows);
  active = rows.firstElementChild;
  saved = {start: 0, end: 0};
  updateTools();

  return {
    element: panel,
    focusLine: (index) => {
      const row = rows.children[index] ?? rows.firstElementChild;
      restore(row, lengthOf(readRuns(textBox(row))));
    },
    blocks: () => [...rows.children].flatMap((row) => {
      const kind = row.dataset.kind;
      const runs = readRuns(textBox(row));
      if ((kind === 'check' || listTags[kind]) && !runs.some((run) => run.text.trim())) return [];
      if (kind === 'check') {
        return [{kind, runs, done: row.querySelector('input[type="checkbox"]').checked}];
      }
      return [{kind, runs}];
    }),
  };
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
  const writing = method !== 'GET';
  if (writing) {
    state.writes++;
    state.activity++;
  }
  try {
    return await requestApi(path, method, body, headers);
  } finally {
    if (writing) state.writes--;
  }
}

async function requestApi(path, method, body, headers) {
  const options = {method, headers: {...headers}, cache: 'no-store'};
  if (method !== 'GET') {
    state.csrf ??= state.user?.csrf ?? (await api('auth/csrf')).csrf;
    options.headers['X-CSRF-Token'] = state.csrf;
  }
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch(new URL(path, apiBase), options);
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
  state.activity++;
  $('#dialog').classList.toggle('entry-dialog', content[0]?.classList.contains('entry-form') ?? false);
  $('#dialog-title').textContent = title;
  $('#dialog-body').replaceChildren(...content);
  $('#dialog-error').hidden = true;
  if (!$('#dialog').open) $('#dialog').showModal();
}

function closeDialog() {
  $('#dialog').close();
  $('#dialog-body').replaceChildren();
}

function dismissDialog() {
  const dialog = $('#dialog');
  if (dialog.classList.contains('entry-dialog') && dialog.querySelector('[data-entry-action]:disabled')) return;
  closeDialog();
}

function today() {
  return new Intl.DateTimeFormat('sv-SE', {timeZone: state.user.timezone}).format(new Date());
}

function ymd(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function shiftDate(value, days) {
  const date = new Date(value + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function dateFromKey(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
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
  state.loading++;
  try {
    state.areas = (await api('areas')).items;
    state.area = state.areas.find((area) => area.id === preferred) ?? state.areas[0] ?? null;
    renderAreas();
    await render();
  } finally {
    state.loading--;
  }
}

function renderAreas() {
  $('#no-area').hidden = Boolean(state.area);
  $('#area-content').hidden = !state.area;
  const areas = $('#areas');
  const scroll = areas.scrollLeft;
  areas.replaceChildren(...state.areas.map((area) => {
    const item = button(area.name, async () => {
      if (!await finishInline()) return;
      state.area = area;
      state.calendar = '';
      renderAreas();
      await render();
    });
    item.setAttribute('aria-pressed', String(area.id === state.area?.id));
    item.replaceChildren(areaSymbol(area), node('span', area.name));
    return item;
  }));
  areas.scrollLeft = scroll;
}

function loadAreaIcons() {
  if (!areaIconRequest) {
    areaIconRequest = fetch(new URL('./area-icons.json', import.meta.url)).then(async (response) => {
      if (!response.ok) throw new Error('Die Symbolsammlung konnte nicht geladen werden.');
      areaIconCatalog = await response.json();
      areaIcons = new Map(Object.values(areaIconCatalog).flat().map(([key, label, path]) => [key, {label, path}]));
    }).catch((error) => {
      areaIconRequest = null;
      throw error;
    });
  }
  return areaIconRequest;
}

function areaSymbol(area) {
  const color = /^#[0-9a-f]{6}$/i.test(area.color) ? area.color : defaultAreaColor;
  const symbol = icon('folder', areaIcons.get(area.icon)?.path);
  symbol.setAttribute('color', color);
  const [red, green, blue] = color.slice(1).match(/../g).map((part) => parseInt(part, 16));
  const light = red * .2126 + green * .7152 + blue * .0722 > 150;
  const badge = node('span', '', light ? 'area-symbol area-symbol-dark' : 'area-symbol');
  if (area.background === 'transparent' || /^#[0-9a-f]{6}$/i.test(area.background)) {
    badge.style.backgroundColor = area.background;
  }
  badge.append(symbol);
  return badge;
}

async function areaForm(area = null) {
  await loadAreaIcons();
  let selected = areaIcons.has(area?.icon) ? area.icon : 'folder';
  const {form, submit} = formWithSubmit(area ? 'Speichern' : 'Bereich anlegen', async () => {
    const appearance = {icon: selected, color: color.value, background: background()};
    if (area) {
      const saved = await api(path('appearance', area), 'PATCH', appearance);
      state.areas = state.areas.map((current) => current.id === saved.id ? {...current, ...saved} : current);
      state.area = state.areas.find((current) => current.id === area.id);
      closeDialog();
      renderAreas();
      return;
    }
    const created = await api('areas', 'POST', {name: name.value, ...appearance});
    state.calendar = '';
    closeDialog();
    await loadAreas(created.id);
  });
  const name = input('name');
  name.required = true;
  name.maxLength = 120;
  const color = input('color', area?.color ?? defaultAreaColor, 'color');
  const initialMode = area?.background === 'transparent' ? 'transparent' : area?.background ? 'custom' : 'auto';
  const mode = select('background_mode', [['auto', 'Automatisch'], ['custom', 'Eigene Farbe'], ['transparent', 'Transparent']], initialMode);
  const backgroundColor = input('background_color', initialMode === 'custom' ? area.background : '#f0eef6', 'color');
  const backgroundField = field('Hintergrundfarbe', backgroundColor);
  const background = () => mode.value === 'custom' ? backgroundColor.value : mode.value === 'transparent' ? 'transparent' : null;
  const preview = node('span', '', 'area-symbol-preview');
  const refreshPreview = () => {
    backgroundField.hidden = mode.value !== 'custom';
    const {label} = areaIcons.get(selected);
    preview.replaceChildren(areaSymbol({icon: selected, color: color.value, background: background()}), node('span', label));
  };
  const choices = areaIconPicker(selected, (key) => {
    selected = key;
    refreshPreview();
  });
  color.addEventListener('input', refreshPreview);
  mode.addEventListener('change', refreshPreview);
  backgroundColor.addEventListener('input', refreshPreview);
  const colorRow = node('div', '', 'area-color-row');
  colorRow.append(field('Symbolfarbe', color), field('Hintergrund', mode), backgroundField);
  refreshPreview();
  if (!area) form.append(field('Name', name));
  form.append(choices, preview, colorRow, submit);
  dialog(area ? 'Bereichssymbol · ' + area.name : 'Neuer Bereich', form);
}

function areaIconPicker(initial, choose) {
  let selected = initial;
  const groups = Object.entries(areaIconCatalog).map(([category, icons]) => [category, icons.map(
    ([id, label, path, keywords]) => ({
      id, label, path, search: foldSearch([id, label, category, keywords].join(' ')),
    }),
  )]);
  const picker = node('fieldset', '', 'entry-choices area-icon-choices');
  picker.append(node('legend', 'Symbol'));
  const search = input('icon_search', '', 'search');
  search.placeholder = 'Symbole suchen …';
  search.setAttribute('aria-label', 'Symbole suchen');
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) event.preventDefault();
  });
  const list = node('div', '', 'area-icon-results');
  const count = node('small', '', 'area-icon-count');
  count.setAttribute('role', 'status');
  picker.append(search, count, list);

  function renderChoices() {
    const terms = foldSearch(search.value).trim().split(/\s+/).filter(Boolean);
    const sections = [];
    let visible = 0;
    for (const [category, icons] of groups) {
      const matches = icons.filter((entry) => terms.every((term) => entry.search.includes(term)));
      if (!matches.length) continue;
      visible += matches.length;
      const section = node('section');
      const grid = node('div', '', 'choice-grid');
      for (const {id, label, path} of matches) {
        const radio = input('areaIcon', id, 'radio');
        radio.className = 'sr-only';
        radio.checked = selected === id;
        radio.addEventListener('change', () => {
          selected = id;
          choose(id);
        });
        const choice = node('label', '', 'entry-choice');
        const symbol = node('span', '', 'entry-choice-icon');
        symbol.append(icon(id, path));
        choice.append(radio, symbol, node('span', label));
        grid.append(choice);
      }
      section.append(node('h3', category, 'area-icon-category'), grid);
      sections.push(section);
    }
    count.textContent = visible === 0 ? 'Keine passenden Symbole' : visible + (visible === 1 ? ' Symbol' : ' Symbole');
    list.replaceChildren(...sections);
    list.scrollTop = 0;
  }
  search.addEventListener('input', renderChoices);
  renderChoices();
  return picker;
}

function createArea() {
  return areaForm();
}

async function finishInline() {
  const editor = state.inline;
  return editor ? editor.finish() : true;
}

async function openInline(cardElement, entry, area, blockIndex) {
  if (!await finishInline() || !cardElement.isConnected) return;
  state.activity++;
  state.generation++;
  let latest = entry;
  let timer = null;
  let pending;
  let failure;
  let closing;
  const endpoint = path('entries/' + entry.id, area);
  const title = input('title', entry.title);
  title.maxLength = 200;
  title.setAttribute('aria-label', 'Titel');
  const editor = inlineNoteEditor(entry.data, true, schedule);
  const draft = () => ({title: title.value, data: {blocks: editor.blocks()}});
  let saved = JSON.stringify(draft());
  const status = node('span', '', 'inline-status');
  status.setAttribute('role', 'status');
  const retry = button('Erneut versuchen', () => {
    failure = null;
    return save();
  });
  const reload = button('Entwurf verwerfen und neu laden', async () => {
    latest = await api(endpoint);
    replace(true);
  });
  const done = button('Fertig', () => finish(true));
  retry.hidden = reload.hidden = true;
  const footer = node('div', '', 'inline-actions');
  footer.append(status, retry, reload, done);
  const controls = node('div', '', 'card-inline-editor');
  controls.append(title, editor.element, footer);
  title.addEventListener('input', (event) => {
    if (!event.isComposing) schedule();
  });
  title.addEventListener('compositionend', schedule);

  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (failure?.status === 412) return;
    if (failure && !failure.status) return;
    failure = null;
    retry.hidden = reload.hidden = true;
    status.textContent = 'Ungespeichert';
    timer = setTimeout(() => {
      timer = null;
      save();
    }, 800);
  }

  async function save() {
    if (pending) {
      const succeeded = await pending;
      return succeeded && (timer !== null || await save());
    }
    if (failure) return false;
    const body = draft();
    const serialized = JSON.stringify(body);
    if (serialized === saved) {
      status.textContent = 'Gespeichert';
      return true;
    }
    if (!body.title.trim()) {
      status.textContent = 'Bitte einen Titel eingeben.';
      reload.hidden = false;
      return false;
    }
    status.textContent = 'Speichert …';
    pending = (async () => {
      try {
        latest = await api(endpoint, 'PATCH', body, {'If-Match': '"' + latest.version + '"'});
        saved = serialized;
        status.textContent = saved === JSON.stringify(draft()) ? 'Gespeichert' : 'Ungespeichert';
        return true;
      } catch (error) {
        failure = error;
        const conflict = error.status === 412;
        if (conflict) status.textContent = 'Die Notiz wurde woanders geändert. Dein Entwurf ist noch hier.';
        else status.textContent = error.status ? error.message : 'Speichern fehlgeschlagen. Die Verbindung ist unterbrochen.';
        retry.hidden = conflict;
        reload.hidden = false;
        return false;
      } finally {
        pending = null;
      }
    })();
    return pending;
  }

  function replace(focus = false) {
    if (state.inline !== session) return;
    clearTimeout(timer);
    state.inline = null;
    const replacement = card(latest, true, area);
    cardElement.replaceWith(replacement);
    if (focus) replacement.querySelector('.card-title')?.focus();
  }

  function finish(focus = false) {
    if (state.inline !== session) return true;
    if (closing) return closing;
    closing = (async () => {
      do {
        clearTimeout(timer);
        timer = null;
        if (!await save()) return false;
      } while (saved !== JSON.stringify(draft()));
      replace(focus);
      return true;
    })().finally(() => { closing = null; });
    return closing;
  }

  const session = {finish};
  state.inline = session;
  cardElement.classList.add('card-editing');
  cardElement.replaceChildren(controls);
  controls.addEventListener('focusout', () => setTimeout(() => {
    if (!closing && document.hasFocus() && !controls.contains(document.activeElement) && state.inline === session) finish();
  }, 0));
  if (blockIndex === undefined) title.focus();
  else editor.focusLine(blockIndex);
}

function card(entry, writable, area = state.area) {
  const result = node('article', '', 'card');
  result.dataset.type = entry.type;
  result.dataset.id = entry.id;
  result.dataset.version = entry.version;
  result.dataset.writable = String(writable);
  const inline = entry.type === 'note' && writable && !entry.archived;
  const heading = node('header', '', 'card-heading');
  const symbol = node('span', '', 'card-type');
  symbol.title = views[entry.type];
  symbol.append(icon(entry.type));
  const title = node('h3');
  title.append(button(entry.title, () => inline ? openInline(result, entry, area) : editEntry(entry), 'card-title'));
  heading.append(symbol, title);
  if (entry.data.pinned) {
    const pinned = node('span', '', 'card-pin');
    pinned.title = 'Angeheftet';
    pinned.append(icon('pin'), node('span', 'Angeheftet', 'sr-only'));
    heading.append(pinned);
  }
  if (inline) heading.append(iconButton('settings', 'Details zu „' + entry.title + '“', () => editEntry(entry), 'quiet icon-button card-details'));
  result.append(heading);
  if (entry.type === 'note') {
    const body = node('div', '', 'note-card-body');
    const blocks = noteBlocks(entry.data);
    let list;
    for (const [index, block] of blocks.entries()) {
      const tag = listTags[block.kind];
      if (!tag) list = null;
      if (block.kind !== 'check') {
        const content = inline
          ? button('', () => openInline(result, entry, area, index), 'card-edit-line')
          : node(tag ? 'span' : 'p', '', 'note-card-text');
        richText(content, block.runs);
        if (inline && !content.textContent.trim()) content.setAttribute('aria-label', blockLabels[block.kind] + ' bearbeiten');
        if (tag) {
          if (list?.localName !== tag) {
            list = node(tag, '', 'note-card-list');
            body.append(list);
          }
          const item = node('li');
          item.append(content);
          list.append(item);
        } else body.append(content);
        continue;
      }
      const row = node(inline ? 'div' : 'label', '', 'note-card-check');
      const check = input('item', block.done, 'checkbox');
      check.disabled = !writable || entry.archived;
      const label = inline ? button('', () => openInline(result, entry, area, index), 'card-edit-line') : node('span');
      richText(label, block.runs);
      if (inline) check.setAttribute('aria-label', label.textContent);
      check.addEventListener('change', () => guard(async () => {
        if (!await finishInline() || !result.isConnected) {
          check.checked = block.done;
          return;
        }
        const indexInChecks = [...result.querySelectorAll('input[type="checkbox"]')].indexOf(check);
        const controls = result.querySelectorAll('input, button');
        for (const control of controls) control.disabled = true;
        try {
          const content = blocks.map((current, position) => position === index ? {...current, done: check.checked} : current);
          const updated = await api(path('entries/' + entry.id, area), 'PATCH', {data: {blocks: content}}, {'If-Match': '"' + entry.version + '"'});
          const replacement = card(updated, writable, area);
          result.replaceWith(replacement);
          replacement.querySelectorAll('input[type="checkbox"]')[indexInChecks]?.focus();
        } catch (error) {
          check.checked = block.done;
          throw error;
        } finally {
          for (const control of controls) control.disabled = false;
        }
      }, check));
      row.append(check, label);
      body.append(row);
    }
    if (inline && !blocks.length) body.append(button('Text hinzufügen', () => openInline(result, entry, area, 0), 'card-edit-line muted'));
    if (body.childElementCount) result.append(body);
  } else if (entry.data.text) {
    result.append(node('p', entry.data.text));
  }
  if (entry.type === 'task') {
    const details = [entry.data.done ? 'Erledigt' : 'Offen', entry.data.due].filter(Boolean).join(' · ');
    result.append(node('small', details));
  }
  if (entry.attachments?.length) result.append(fileList(entry, entry.attachments, null, true));
  if (entry.data.labels.length) {
    const tags = node('div', '', 'chips');
    tags.append(...entry.data.labels.map((label) => node('span', label, 'chip')));
    result.append(tags);
  }
  if (writable && !entry.archived && ['note','task'].includes(entry.type)) {
    fileDrop(result, result, files => editEntry(entry, files));
  }
  return result;
}

function showView(area, view) {
  $('#area-title').textContent = area.name;
  $('#new-entry').hidden = area.role === 'reader';
  $('#members').hidden = area.role !== 'owner';
  $('#area-appearance').hidden = area.role !== 'owner';
  $('#filters').hidden = view === 'calendar';
  $('#calendar-toolbar').hidden = view !== 'calendar';
  for (const item of document.querySelectorAll('#views button')) {
    item.setAttribute('aria-pressed', String(item.dataset.view === view));
  }
}

function showCards(items, area, append) {
  const results = $('#results');
  if (!items.length && !append) {
    if (!results.querySelector('.empty-entries')) {
      results.replaceChildren(node('p', 'Keine Einträge gefunden.', 'muted empty-entries'));
    }
    return;
  }
  const container = results.querySelector('.cards') ?? node('div', '', 'cards');
  const existing = new Map([...container.children].map((element) => [element.dataset.id, element]));
  const wanted = new Set(items.map((entry) => entry.id));
  const writable = area.role !== 'reader';
  const focused = document.activeElement;
  const focusedCard = focused?.closest('.card');
  const focusIndex = focusedCard ? [...focusedCard.querySelectorAll('button,input')].indexOf(focused) : -1;
  if (!append) for (const [id, element] of existing) {
    if (!wanted.has(id)) element.remove();
  }
  let position = append ? null : container.firstElementChild;
  for (const entry of items) {
    let element = existing.get(entry.id);
    if (!element || element.dataset.version !== String(entry.version) || element.dataset.writable !== String(writable)) {
      const replacement = card(entry, writable, area);
      if (element === position) position = replacement;
      element?.replaceWith(replacement);
      if (focusedCard && element === focusedCard) replacement.querySelectorAll('button,input')[focusIndex]?.focus({preventScroll: true});
      element = replacement;
    }
    if (element !== position && (!append || !element.isConnected)) container.insertBefore(element, position);
    position = append ? null : element.nextElementSibling;
  }
  if (!container.isConnected) results.replaceChildren(container);
  if (focused?.isConnected && container.contains(focused) && document.activeElement !== focused) focused.focus({preventScroll: true});
}

async function render(append = false, refresh = null) {
  const area = refresh ? refresh.area : state.area;
  const generation = refresh ? state.generation : ++state.generation;
  const view = state.view;
  const isCurrent = () => state.generation === generation && (refresh?.valid() ?? true);
  const sameView = area?.id === state.displayedArea && view === state.displayedView;
  const commit = () => {
    refresh?.commit();
    if (area) showView(area, view);
    state.displayedArea = area?.id;
    state.displayedView = view;
  };
  if (!area) {
    if (isCurrent()) commit();
    return;
  }
  if (!refresh && !sameView) {
    showView(area, view);
    $('#more').hidden = true;
    $('#results').replaceChildren(node('p', 'Lädt …', 'muted'));
  }
  if (!refresh) state.loading++;
  try {
    if (view === 'calendar') {
      $('#more').hidden = true;
      await renderCalendar(isCurrent, area, area.id === state.displayedArea ? state.calendar : '', commit);
      return;
    }
    await renderEntries(area, view, append, refresh && sameView ? state.pages : 1, isCurrent, commit);
  } finally {
    if (!refresh) state.loading--;
  }
}

async function renderEntries(area, view, append, pages, valid, commit) {
  const query = new URLSearchParams({
    archived: view === 'archive' ? '1' : '0',
    type: view === 'archive' ? '' : view,
    ...state.filters,
  });
  const entries = new Map();
  let next = append ? state.offset : 0;
  let loaded = 0;
  while (loaded < pages && next !== null) {
    query.set('offset', next);
    const {items, next_offset} = await api(path('entries?' + query, area));
    if (!valid()) return;
    for (const entry of items) entries.set(entry.id, entry);
    next = next_offset;
    loaded++;
  }
  if (!valid()) return;
  commit();
  showCards([...entries.values()], area, append);
  state.pages = append ? state.pages + loaded : pages;
  state.offset = next;
  $('#more').hidden = next === null;
}

function canRefresh() {
  return state.user && !document.hidden && !state.inline && !state.writes && !state.loading && !$('dialog[open]');
}

async function refreshWorkspace() {
  if (!canRefresh() || state.refreshing) return;
  state.refreshing = true;
  const {generation, activity} = state;
  const valid = () => canRefresh() && state.generation === generation && state.activity === activity;
  try {
    const {items} = await api('areas');
    if (!valid()) return;
    const area = items.find(({id}) => id === state.area?.id) ?? items[0] ?? null;
    await render(false, {area, valid, commit: () => {
      const changed = JSON.stringify(items) !== JSON.stringify(state.areas) || area?.id !== state.area?.id;
      if (area?.id !== state.area?.id) state.calendar = '';
      state.areas = items;
      state.area = area;
      if (changed) renderAreas();
    }});
  } catch {
    // Keep the current view until the next successful refresh.
  } finally {
    state.refreshing = false;
  }
}

function calendarDays(month) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const leading = (first.getDay() + 6) % 7;
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil((leading + last) / 7);
  first.setDate(first.getDate() - leading);
  return Array.from({length: weeks * 7 + 1}, (_, index) => {
    const day = new Date(first);
    day.setDate(day.getDate() + index);
    return day;
  });
}

function calendarPeriod(anchor, mode) {
  const date = dateFromKey(anchor);
  const monthStart = ymd(new Date(date.getFullYear(), date.getMonth(), 1));
  const monthEnd = ymd(new Date(date.getFullYear(), date.getMonth() + 1, 1));
  const monthTitle = new Intl.DateTimeFormat('de-AT', {month: 'long', year: 'numeric'}).format(date);
  if (mode === 'month') {
    const days = calendarDays(date);
    return {days, from: ymd(days[0]), to: ymd(days.at(-1)), monthStart, monthEnd, title: monthTitle};
  }
  if (mode === 'list') return {from: monthStart, to: monthEnd, title: monthTitle};
  if (mode === 'day') {
    return {from: anchor, to: shiftDate(anchor, 1), title: new Intl.DateTimeFormat('de-AT', {dateStyle: 'full'}).format(date)};
  }
  const monday = shiftDate(anchor, -((date.getDay() + 6) % 7));
  const sunday = dateFromKey(shiftDate(monday, 6));
  const format = new Intl.DateTimeFormat('de-AT', {day: 'numeric', month: 'short', year: 'numeric'});
  return {from: monday, to: shiftDate(monday, 7), title: format.formatRange(dateFromKey(monday), sunday)};
}

function calendarSpan(item) {
  const start = item.start.slice(0, 10);
  const endDay = item.end?.slice(0, 10) ?? start;
  const endsAtMidnight = item.end?.length === 10 || item.end?.slice(11, 19) === '00:00:00';
  return {item, start, end: endsAtMidnight ? endDay : shiftDate(endDay, 1)};
}

function calendarSegments(spans, keys) {
  const firstDay = keys[0];
  const endDay = keys.at(-1);
  return spans.filter(({start, end}) => start < endDay && end > firstDay).map((span) => ({
    ...span,
    first: span.start <= firstDay ? 0 : keys.indexOf(span.start),
    last: span.end >= endDay ? keys.length - 1 : keys.indexOf(span.end),
  })).sort((a, b) => a.first - b.first || b.last - a.last || a.start.localeCompare(b.start));
}

function assignCalendarLanes(segments) {
  const ends = [];
  for (const segment of segments) {
    const available = ends.findIndex((end) => end <= segment.first);
    segment.lane = available === -1 ? ends.length : available;
    ends[segment.lane] = segment.last;
  }
  return ends.length;
}

function calendarBar(item, start, end, firstDay, endDay) {
  const action = button(calendarTitle(item.entry), () => editEntry(item.entry), 'calendar-event');
  action.classList.toggle('calendar-event-range', end > shiftDate(start, 1));
  action.classList.toggle('continues-before', start < firstDay);
  action.classList.toggle('continues-after', end > endDay);
  action.title = item.entry.title;
  return action;
}

function calendarWeek(days, spans, month, currentDate) {
  const week = node('div', '', 'month-week');
  const keys = days.map(ymd);
  const firstDay = keys[0];
  const nextWeek = keys[7];
  days.slice(0, 7).forEach((date, index) => {
    const key = keys[index];
    const cell = node('div', '', 'day');
    cell.style.gridColumn = String(index + 1);
    cell.classList.toggle('outside', date.getMonth() !== month.getMonth());
    cell.classList.toggle('today', key === currentDate);
    const dateLabel = node('time', String(date.getDate()), 'day-number');
    dateLabel.dateTime = key;
    if (key === currentDate) dateLabel.setAttribute('aria-current', 'date');
    cell.append(dateLabel);
    week.append(cell);
  });

  const segments = calendarSegments(spans, keys);
  const laneCount = assignCalendarLanes(segments);
  for (const {item, start, end, first, last, lane} of segments) {
    const action = calendarBar(item, start, end, firstDay, nextWeek);
    action.style.gridColumn = (first + 1) + ' / ' + (last + 1);
    action.style.gridRow = String(lane + 2);
    week.append(action);
  }
  week.style.gridTemplateRows = 'var(--calendar-date-height) ' +
    (laneCount ? 'repeat(' + laneCount + ', max-content) ' : '') + '1fr';
  return week;
}

function agendaTiming({item, start, end}) {
  if (item.start.length === 10) {
    if (item.entry.type === 'birthday') return 'Geburtstag';
    if (item.entry.type === 'task') return 'Aufgabe fällig';
    const last = shiftDate(end, -1);
    if (start === last) return 'Ganztägig';
    const format = new Intl.DateTimeFormat('de-AT', {day: 'numeric', month: 'short'});
    return 'Ganztägig · ' + format.formatRange(dateFromKey(start), dateFromKey(last));
  }
  const startTime = item.start.slice(11, 16);
  if (start === item.end.slice(0, 10)) return startTime + '–' + item.end.slice(11, 16);
  const format = new Intl.DateTimeFormat('de-AT', {day: 'numeric', month: 'short'});
  return format.format(dateFromKey(start)) + ', ' + startTime + ' – ' +
    format.format(dateFromKey(item.end.slice(0, 10))) + ', ' + item.end.slice(11, 16);
}

function calendarAgenda(spans, from, to, full = false) {
  const agenda = node('section', '', full ? 'agenda agenda-full' : 'agenda');
  agenda.append(node('h3', full ? 'Terminübersicht' : 'Agenda'));
  const format = new Intl.DateTimeFormat('de-AT', {weekday: 'short', day: 'numeric', month: 'long'});
  let day;
  let group;
  for (const span of spans) {
    if (span.start >= to || span.end <= from) continue;
    const key = span.start < from ? from : span.start;
    if (day !== key) {
      day = key;
      group = node('div', '', 'agenda-day');
      const heading = node('h4');
      const label = node('time', format.format(dateFromKey(key)));
      label.dateTime = key;
      heading.append(label);
      group.append(heading);
      agenda.append(group);
    }
    const action = button('', () => editEntry(span.item.entry), 'agenda-item');
    action.append(node('span', calendarTitle(span.item.entry)), node('small', agendaTiming(span)));
    group.append(action);
  }
  if (!day) agenda.append(node('p', 'Keine Einträge in diesem Monat.', 'muted'));
  return agenda;
}

function clockMinutes(value) {
  return Number(value.slice(11, 13)) * 60 + Number(value.slice(14, 16)) + Number(value.slice(17, 19)) / 60;
}

function clockLabel(minutes) {
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(Math.floor(minutes % 60)).padStart(2, '0');
}

function timelineSegments(spans, day) {
  return spans.filter(({start, end}) => start <= day && end > day).map(({item, start}) => {
    const first = start === day ? clockMinutes(item.start) : 0;
    let finish = item.end.slice(0, 10) === day ? clockMinutes(item.end) : 1440;
    if (finish <= first) finish = Math.min(1440, first + (Date.parse(item.end) - Date.parse(item.start)) / 60000);
    return {item, first, finish, last: Math.min(1440, Math.max(finish, first + 25))};
  }).sort((a, b) => a.first - b.first || b.last - a.last);
}

function timelineTrack(segments) {
  const track = node('div', '', 'timeline-track');
  let cluster = [];
  let clusterEnd = 0;
  function drawCluster() {
    const lanes = assignCalendarLanes(cluster);
    for (const {item, first, finish, last, lane} of cluster) {
      const timing = clockLabel(first) + '–' + clockLabel(finish);
      const action = button('', () => editEntry(item.entry), 'timeline-event');
      action.title = item.entry.title + ' · ' + timing;
      action.append(node('span', timing, 'timeline-event-time'), node('span', calendarTitle(item.entry), 'timeline-event-title'));
      action.style.top = (first / 14.4) + '%';
      action.style.height = ((last - first) / 14.4) + '%';
      action.style.left = (lane * 100 / lanes) + '%';
      action.style.width = (100 / lanes) + '%';
      track.append(action);
    }
    cluster = [];
  }
  for (const segment of segments) {
    if (cluster.length && segment.first >= clusterEnd) drawCluster();
    cluster.push(segment);
    clusterEnd = Math.max(clusterEnd, segment.last);
  }
  drawCluster();
  return track;
}

function calendarTimeline(mode, period, spans, currentDate, scroll) {
  const days = mode === 'week' ? 7 : 1;
  const keys = Array.from({length: days + 1}, (_, index) => shiftDate(period.from, index));
  const timeline = node('div', '', 'calendar-timeline');
  timeline.classList.toggle('calendar-timeline-week', mode === 'week');
  timeline.style.setProperty('--calendar-timeline-columns', '3.2rem repeat(' + days + ', minmax(0, 1fr))');
  const dayHeader = node('div', '', 'timeline-header');
  dayHeader.append(node('span'));
  const format = new Intl.DateTimeFormat('de-AT', {weekday: 'short', day: 'numeric', month: 'numeric'});
  for (const key of keys.slice(0, -1)) {
    const label = format.format(dateFromKey(key));
    const head = mode === 'week' ? button('', () => changeCalendarView('day', key), 'timeline-day') : node('span', '', 'timeline-day');
    const date = node('time', label);
    date.dateTime = key;
    head.append(date);
    if (key === currentDate) head.setAttribute('aria-current', 'date');
    dayHeader.append(head);
  }
  const allDay = node('div', '', 'timeline-all-day');
  allDay.append(node('span', 'Ganztägig', 'timeline-all-day-label'));
  const undated = calendarSegments(spans.filter(({item}) => item.start.length === 10), keys);
  assignCalendarLanes(undated);
  for (const {item, start, end, first, last, lane} of undated) {
    const action = calendarBar(item, start, end, period.from, period.to);
    action.style.gridColumn = (first + 2) + ' / ' + (last + 2);
    action.style.gridRow = String(lane + 1);
    allDay.append(action);
  }
  const times = node('div', '', 'timeline-times');
  for (let hour = 0; hour < 24; hour++) times.append(node('div', clockLabel(hour * 60)));
  timeline.append(dayHeader, allDay, times);
  const timed = spans.filter(({item}) => item.start.length > 10);
  let firstHour = 24;
  for (const key of keys.slice(0, -1)) {
    const segments = timelineSegments(timed, key);
    if (segments.length) firstHour = Math.min(firstHour, Math.floor(segments[0].first / 60));
    const track = timelineTrack(segments);
    track.setAttribute('aria-label', format.format(dateFromKey(key)));
    timeline.append(track);
  }
  scroll.append(timeline);
  return firstHour === 24 ? 8 : Math.max(0, firstHour - 1);
}

async function renderCalendar(valid, area, requestedCalendar, commit) {
  const {calendarDate: anchor, calendarMode: mode} = state;
  const period = calendarPeriod(anchor, mode);
  const calendars = (await api(path('calendars', area))).items.filter((calendar) => !calendar.archived);
  if (!valid()) return;
  const selected = calendars.some((calendar) => calendar.id === requestedCalendar) ? requestedCalendar : '';
  const query = new URLSearchParams({from: period.from, to: period.to, calendar_id: selected});
  const {items} = await api(path('agenda?' + query, area));
  if (!valid()) return;
  commit();
  state.calendar = selected;
  const currentDate = today();
  const periodKey = [area.id, mode, period.from].join(':');
  const calendarKey = JSON.stringify([periodKey, area.role, currentDate, selected, calendars, items]);
  if (state.calendarKey === calendarKey && $('#results .calendar-layout')) return;
  state.calendarKey = calendarKey;
  const choice = $('#calendar-filter');
  if (JSON.stringify([...choice.options].map((option) => [option.value, option.text])) !==
      JSON.stringify([['', 'Alle Kalender'], ...calendars.map(({id, name}) => [id, name])])) {
    choice.replaceChildren(new Option('Alle Kalender', ''), ...calendars.map((calendar) => new Option(calendar.name, calendar.id)));
  }
  choice.value = selected;
  $('#month-title').textContent = period.title;
  const navUnit = {month: 'Monat', list: 'Monat', week: 'Woche', day: 'Tag'}[mode];
  $('#previous-month').setAttribute('aria-label', (mode === 'week' ? 'Vorige ' : 'Voriger ') + navUnit);
  $('#next-month').setAttribute('aria-label', (mode === 'week' ? 'Nächste ' : 'Nächster ') + navUnit);
  for (const control of document.querySelectorAll('#calendar-modes button')) {
    control.setAttribute('aria-pressed', String(control.dataset.calendarMode === mode));
  }
  const spans = items.map(calendarSpan);
  const calendar = node('div', '', 'calendar-layout calendar-layout-' + mode);
  if (mode === 'month') {
    const grid = node('div', '', 'month');
    grid.append(...['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((day) => node('div', day, 'weekday')));
    const month = dateFromKey(anchor);
    for (let index = 0; index < period.days.length - 1; index += 7) {
      grid.append(calendarWeek(period.days.slice(index, index + 8), spans, month, currentDate));
    }
    calendar.append(grid, calendarAgenda(spans, period.monthStart, period.monthEnd));
    $('#results').replaceChildren(calendar);
    return;
  }
  if (mode === 'list') {
    calendar.append(calendarAgenda(spans, period.from, period.to, true));
    $('#results').replaceChildren(calendar);
    return;
  }
  const previous = $('#results .timeline-scroll');
  const restore = previous?.dataset.periodKey === periodKey;
  const scroll = node('div', '', 'timeline-scroll');
  scroll.dataset.periodKey = periodKey;
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', mode === 'week' ? 'Wochenkalender' : 'Tageskalender');
  const firstHour = calendarTimeline(mode, period, spans, currentDate, scroll);
  calendar.append(scroll);
  const left = restore ? previous.scrollLeft : 0;
  const top = restore ? previous.scrollTop : null;
  $('#results').replaceChildren(calendar);
  scroll.scrollLeft = left;
  scroll.scrollTop = top ?? firstHour * scroll.querySelector('.timeline-times > div').offsetHeight;
}

function changeCalendarView(mode, date = state.calendarDate) {
  state.calendarMode = mode;
  state.calendarDate = date;
  return render();
}

function moveCalendar(shift) {
  const {calendarMode: mode, calendarDate: anchor} = state;
  if (mode === 'day' || mode === 'week') {
    return changeCalendarView(mode, shiftDate(anchor, shift * (mode === 'week' ? 7 : 1)));
  }
  const date = dateFromKey(anchor);
  const year = date.getFullYear();
  const month = date.getMonth() + shift;
  const last = new Date(year, month + 1, 0).getDate();
  return changeCalendarView(mode, ymd(new Date(year, month, Math.min(last, date.getDate()))));
}

function fileUrl(entry, file, kind) {
  return new URL(path('entries/' + entry.id + '/attachments/' + file.id + '/' + kind), apiBase).href;
}

function fileAction(symbol, label, url) {
  const link = node('a', '', 'icon-button');
  link.href = url;
  link.title = label;
  link.setAttribute('aria-label', label);
  link.append(icon(symbol));
  return link;
}

function viewImage(url, original, name) {
  const viewer = node('dialog', '', 'file-viewer');
  viewer.setAttribute('aria-label', 'Bildvorschau · ' + name);
  const img = node('img');
  img.alt = name;
  const actions = node('div', '', 'viewer-actions');
  const download = fileAction('download', 'Original herunterladen', original);
  download.download = name;
  const open = fileAction('external', 'Bild in neuem Tab öffnen', url);
  open.target = '_blank';
  open.rel = 'noopener noreferrer';
  const close = iconButton('close', 'Bildvorschau schließen', () => viewer.close());
  close.autofocus = true;
  actions.append(download, open, close);
  viewer.append(img, actions);
  viewer.onclick = event => { if (event.target === viewer) viewer.close(); };
  const size = new ResizeObserver(() => {
    viewer.classList.toggle('small-image', img.width < actions.offsetWidth + 16 || img.height < actions.offsetHeight + 16);
  });
  size.observe(img);
  viewer.onclose = () => { size.disconnect(); viewer.remove(); };
  img.onerror = () => {
    viewer.close();
    guard(() => { throw new Error('Das Bild konnte nicht geladen werden.'); });
  };
  img.src = url;
  document.body.append(viewer);
  viewer.showModal();
  return viewer;
}

// Only open browser-generated raster images in a new tab for unprocessed files.
async function browserPreview(entry, file) {
  const original = file.url || fileUrl(entry, file, 'original');
  const response = file.local ? null : await fetch(original, {cache: 'no-store'});
  if (response && !response.ok) throw new Error('Anhang nicht verfügbar');
  const blob = file.local || await response.blob();
  const url = URL.createObjectURL(blob.slice(0, blob.size, file.mime));
  try {
    const source = new Image();
    source.src = url;
    await source.decode();
    const canvas = node('canvas');
    const ratio = Math.min(1, 4096 / Math.max(source.naturalWidth, source.naturalHeight));
    canvas.width = Math.max(1, Math.round(source.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(source.naturalHeight * ratio));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    const image = await new Promise(resolve => canvas.toBlob(resolve));
    if (!image) throw new Error();
    const safeUrl = URL.createObjectURL(image);
    const viewer = viewImage(safeUrl, original, file.name);
    viewer.addEventListener('close', () => URL.revokeObjectURL(safeUrl), {once: true});
  } catch {
    throw new Error('Für diese Datei ist keine Bildvorschau verfügbar.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function imageType(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  const formats = {jpg:'jpeg', jpeg:'jpeg', jfif:'jpeg', png:'png', apng:'png', gif:'gif',
    webp:'webp', avif:'avif', bmp:'bmp', ico:'x-icon', svg:'svg+xml', heic:'heic', heif:'heif', tif:'tiff', tiff:'tiff'};
  if (Object.hasOwn(formats, extension)) return 'image/' + formats[extension];
  return file.type?.startsWith('image/') ? file.type : '';
}

function fileDrop(target, highlight, accept) {
  target.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    highlight.classList.add('drag-active');
  });
  target.addEventListener('dragleave', event => {
    if (!target.contains(event.relatedTarget)) highlight.classList.remove('drag-active');
  });
  target.addEventListener('drop', event => {
    highlight.classList.remove('drag-active');
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files);
    guard(() => accept(files));
  });
}

function fileList(entry, files, remove, compact = false) {
  const list = node('div', '', 'file-list' + (compact ? ' compact-files' : ''));
  for (const file of files) {
    const row = node('div', '', 'file-row');
    const link = node('a', file.name);
    link.title = file.name;
    if (!file.local) {
      link.href = fileUrl(entry, file, 'original');
      link.download = file.name;
    }
    const mime = imageType(file.local || file);
    if (file.preview || mime) {
      const show = button('', () => file.preview && !file.local
        ? viewImage(fileUrl(entry, file, 'image'), link.href, file.name)
        : browserPreview(entry, {...file, mime}), 'file-thumb');
      show.setAttribute('aria-label', 'Bild ansehen · ' + file.name);
      const img = node('img');
      img.alt = '';
      img.loading = 'lazy';
      img.onerror = () => show.replaceChildren(icon('photo'));
      if (file.url || file.preview) {
        img.src = file.url || fileUrl(entry, file, 'thumb');
        show.append(img);
      } else show.append(icon('photo'));
      row.append(show);
    } else row.append(node('span', '📄'));
    const size = file.size < 1048576 ? Math.ceil(file.size / 1024) + ' KiB' : (file.size / 1048576).toFixed(1) + ' MiB';
    row.append(link, node('small', size));
    if (remove) row.append(iconButton('close', 'Entfernen · ' + file.name, () => remove(file), 'quiet icon-button'));
    list.append(row);
  }
  return list;
}

function attachmentEditor(entry, form, writable, area) {
  const files = [...(entry?.attachments ?? [])];
  const panel = node('div', '', 'attachments');
  const picker = input('files', '', 'file');
  picker.multiple = true;
  picker.hidden = true;
  const choose = button('', () => picker.click(), 'file-drop');
  choose.append(icon('clip'), node('span', 'Dateien hier ablegen oder auswählen'));
  choose.title = 'Bis zu 10 Dateien à 25 MiB · Ziehen oder einfügen';
  const status = node('small');
  status.setAttribute('role', 'status');
  const list = node('div');
  if (writable) panel.append(picker, choose, status);
  panel.append(list);
  function remove(file) {
    if (file.url) URL.revokeObjectURL(file.url);
    files.splice(files.indexOf(file), 1);
    draw();
  }
  function draw() {
    list.replaceChildren(fileList(entry, files, writable ? remove : null));
    status.textContent = files.length ? files.length + ' / 10' : '';
  }
  draw();
  $('#dialog').addEventListener('close', () => {
    for (const file of files) if (file.url) URL.revokeObjectURL(file.url);
  }, {once: true});
  function add(selected) {
    for (const local of selected) {
      if (files.length >= 10 || !local.size || local.size > 25 * 1024 ** 2) {
        status.textContent = 'Max. 10 Dateien, je 1 Byte bis 25 MiB';
        break;
      }
      const preview = Boolean(imageType(local));
      files.push({local, name: local.name, size: local.size, preview, url: preview ? URL.createObjectURL(local) : null});
      draw();
    }
  }
  picker.onchange = () => { add(picker.files); picker.value = ''; };
  if (writable) {
    fileDrop(form, choose, selected => {
      if (!panel.hidden && !form.inert) add(selected);
    });
    form.addEventListener('paste', event => {
      if (!panel.hidden && !form.inert && event.clipboardData.files.length) {
        event.preventDefault();
        event.stopPropagation();
        add(event.clipboardData.files);
      }
    }, true);
  }
  async function upload() {
    if (panel.hidden) return [];
    for (const [index, file] of files.entries()) {
      if (file.id) continue;
      const label = 'Datei ' + (index + 1) + '/' + files.length;
      status.textContent = label;
      try {
        file.id = await new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('PUT', new URL(path('uploads', area), apiBase));
          xhr.setRequestHeader('X-CSRF-Token', state.user.csrf);
          xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
          xhr.setRequestHeader('Content-Type', 'application/octet-stream');
          xhr.responseType = 'json';
          xhr.upload.onprogress = e => {
            if (e.lengthComputable) status.textContent = label + ' · ' + Math.round(100 * e.loaded / e.total) + ' %';
          };
          xhr.onerror = () => reject(new Error('Upload unterbrochen'));
          xhr.onload = () => xhr.status === 201 && xhr.response?.id ? resolve(xhr.response.id)
            : reject(new Error(xhr.response?.error || 'Upload fehlgeschlagen'));
          xhr.send(file.local);
        });
      } catch (error) {
        status.textContent = 'Erneut speichern zum Wiederholen';
        throw error;
      }
    }
    return files.map(file => file.id);
  }
  return {panel, upload, add};
}

function calendarTitle(entry) {
  return entry.attachments?.length ? '📎' + entry.attachments.length + ' ' + entry.title : entry.title;
}

async function editEntry(entry = null, dropped = []) {
  if (!await finishInline()) return;
  const area = state.area;
  const generation = state.generation;
  state.activity++;
  const writable = area.role !== 'reader';
  const knownLabels = writable ? api(path('labels', area)).then(({items}) => items, () => []) : null;
  const calendars = (await api(path('calendars', area))).items;
  if (generation !== state.generation || area.id !== state.area?.id) return;
  if (dropped.length) {
    entry = await api(path('entries/' + entry.id, area));
    if (generation !== state.generation || area.id !== state.area?.id) return;
  }
  const original = entry?.data ?? {};
  const requestId = crypto.randomUUID();
  let type = entry?.type ?? (state.view === 'calendar' ? 'event' : state.view === 'task' ? 'task' : 'note');
  const {form, submit} = formWithSubmit('Speichern', async () => {
    labels.add();
    const data = {labels: labels.values, pinned: pinned.checked};
    const timezone = original.timezone ?? state.user.timezone;
    if (type === 'note') data.blocks = noteEditor.blocks();
    else data.text = text.value;
    if (type === 'task') { data.due = due.value || null; data.done = done.checked; }
    if (type === 'event') {
      data.all_day = allDay.checked;
      data.start = data.all_day ? start.value : toInstant(start.value, timezone, original.start);
      data.end = data.all_day ? shiftDate(end.value || start.value, 1) : toInstant(end.value, timezone, original.end);
      data.timezone = data.all_day ? null : timezone;
    }
    if (type === 'birthday') {
      data.month_day = monthDay.value.trim();
      data.birth_year = birthYear.value ? Number(birthYear.value) : null;
    }
    const body = {type, title: title.value, data};
    form.inert = true;
    try {
      body.attachment_ids = await attachments.upload();
      if (type === 'event' || type === 'birthday') body.calendar_id = calendar.value;
      if (entry) {
        await api(path('entries/' + entry.id, area), 'PATCH', body, {'If-Match': '"' + entry.version + '"'});
      } else {
        await api(path('entries', area), 'POST', body, {'Idempotency-Key': requestId});
      }
    } finally { form.inert = false; }
    closeDialog();
    notice('Eintrag gespeichert.');
    if (!entry && type === 'event') state.calendarDate = start.value.slice(0, 10);
    if (state.view !== 'archive') state.view = type === 'event' || type === 'birthday' ? 'calendar' : type;
    await render();
  });
  const attachments = attachmentEditor(entry, form, writable, area);
  const title = input('title', entry?.title);
  submit.dataset.entryAction = '';
  title.required = true;
  title.maxLength = 200;
  title.placeholder = 'Titel';
  title.setAttribute('aria-label', 'Titel');
  const text = node('textarea', original.text ?? '');
  text.rows = 6;
  text.maxLength = 40000;
  text.placeholder = 'Hier schreiben …';
  const labels = labelEditor(original.labels ?? [], writable, knownLabels);
  const pinned = input('pinned', original.pinned, 'checkbox');
  const selectedType = node('div', '', 'entry-type-badge');
  selectedType.append(icon(type), views[type]);
  const typeSelect = entry ? selectedType : iconChoices('entry-type', 'Eintragstyp', views, type, (value) => {
    type = value;
    renderFields();
    renderEditor();
  });
  const dynamic = node('div', '', 'entry-fields');
  const calendar = select('calendar', calendars.filter((item) => !item.archived || item.id === entry?.calendar_id)
    .map((item) => [item.id, item.name]), entry?.calendar_id ?? (state.calendar || undefined));
  calendar.required = true;
  const due = input('due', original.due, 'date');
  const done = input('done', original.done, 'checkbox');
  const allDay = input('all_day', original.all_day ?? true, 'checkbox');
  const start = input('start');
  const end = input('end');
  start.required = true;
  const endDateHint = node('small', 'Letzter Tag des Termins. Für einen Tag leer lassen.');
  endDateHint.id = 'event-end-date-hint';
  const monthDay = input('month_day', original.month_day);
  monthDay.placeholder = 'MM-TT';
  monthDay.pattern = '[0-9]{2}-[0-9]{2}';
  monthDay.required = true;
  const birthYear = input('birth_year', original.birth_year, 'number');
  birthYear.min = '1';
  birthYear.max = String(new Date().getFullYear());
  const noteEditor = inlineNoteEditor(original, writable);
  const editor = node('div', '', 'entry-editor-host');
  function renderEditor() {
    attachments.panel.hidden = type === 'birthday';
    editor.replaceChildren(type === 'note' ? noteEditor.element : field('Text', text));
  }
  const date = state.view === 'calendar' ? state.calendarDate : today();
  function updateEndMinimum() {
    end.min = allDay.checked ? start.value : '';
  }
  function timeFields() {
    const wholeDay = allDay.checked;
    start.type = end.type = wholeDay ? 'date' : 'datetime-local';
    const old = entry?.type === 'event' && original.all_day === wholeDay;
    end.required = !wholeDay;
    if (wholeDay) {
      start.value = old ? original.start : date;
      const lastDay = old ? shiftDate(original.end, -1) : '';
      end.value = lastDay === start.value ? '' : lastDay;
      end.setAttribute('aria-describedby', endDateHint.id);
    } else {
      start.value = old ? localTime(original.start, original.timezone) : date + 'T09:00';
      end.value = old ? localTime(original.end, original.timezone) : date + 'T10:00';
      end.removeAttribute('aria-describedby');
    }
    updateEndMinimum();
  }
  timeFields();
  start.addEventListener('input', updateEndMinimum);
  allDay.addEventListener('change', () => { timeFields(); renderFields(); });
  function renderFields() {
    dynamic.replaceChildren();
    dynamic.hidden = type === 'note';
    if (type === 'task') dynamic.append(field('Fällig am', due), field('Erledigt', done));
    if (type === 'event' || type === 'birthday') dynamic.append(field('Kalender', calendar));
    if (type === 'event') {
      dynamic.append(field('Ganztägig', allDay), field('Beginn', start));
      if (allDay.checked) {
        const endDate = node('div');
        endDate.append(field('Enddatum (optional)', end), endDateHint);
        dynamic.append(endDate);
      } else {
        dynamic.append(field('Ende', end), node('small', original.timezone ?? state.user.timezone));
      }
    }
    if (type === 'birthday') dynamic.append(field('Geburtstag (Monat-Tag)', monthDay), field('Geburtsjahr (optional)', birthYear));
  }
  renderFields();
  renderEditor();
  form.className = 'entry-form';
  const fields = node('div', '', 'entry-form-fields');
  fields.append(typeSelect, title, dynamic, editor, attachments.panel, labels.element);
  form.append(fields);
  if (writable) {
    const actions = node('div', '', 'toolbar entry-actions');
    const primaryActions = node('div', '', 'toolbar');
    if (entry) {
      const archive = button(entry.archived ? 'Wiederherstellen' : 'Archivieren', async () => {
        await api(path('entries/' + entry.id, area), 'PATCH', {archived: !entry.archived}, {'If-Match': '"' + entry.version + '"'});
        closeDialog();
        await render();
      });
      archive.dataset.entryAction = '';
      primaryActions.append(archive);
    }
    primaryActions.append(submit);
    actions.append(field('Anheften', pinned), primaryActions);
    form.append(actions);
  } else {
    for (const control of form.querySelectorAll('input, textarea, select, button:not(.file-thumb)')) control.disabled = true;
  }
  dialog(entry ? views[type] + (writable ? ' bearbeiten' : '') : 'Neuer Eintrag', form);
  if (writable && dropped.length) {
    attachments.add(dropped);
    attachments.panel.scrollIntoView({block: 'nearest'});
  } else if (writable) title.focus();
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
  const {form, submit} = formWithSubmit('Konto anlegen', async ({elements}) => {
    const result = await api('users', 'POST', {username: elements.username.value, name: elements.name.value});
    showPasswordLink(result);
  });
  const username = input('username');
  const name = input('name');
  username.required = name.required = true;
  username.maxLength = 64;
  name.maxLength = 120;
  form.append(field('Benutzername', username), field('Anzeigename', name), submit);
  for (const user of items) {
    const row = node('div', '', 'panel');
    row.append(node('strong', user.name + (user.username ? ' · ' + user.username : '')),
      node('p', user.active ? (user.password_set ? 'Freigeschaltet' : 'Passwort ausstehend') : 'Gesperrt', 'muted'));
    if (user.id !== state.user.id) row.append(button(user.active ? 'Sperren' : 'Freischalten', async () => {
      await api('users/' + user.id, 'PATCH', {active: !user.active});
      await showUsers();
    }));
    if (user.active) row.append(button('Passwort-Link erstellen', async () => {
      if (user.username) {
        showPasswordLink(await api('users/' + user.id + '/password-link', 'POST', {}));
        return;
      }
      const {form, submit} = formWithSubmit('Link erstellen', async ({elements}) => {
        showPasswordLink(await api('users/' + user.id + '/password-link', 'POST', {username: elements.username.value}));
      });
      const username = input('username');
      username.required = true;
      username.maxLength = 64;
      form.append(field('Benutzername', username), submit);
      dialog('Lokalen Zugang einrichten', form);
    }));
    list.append(row);
  }
  const {last_backup} = await api('storage/status');
  dialog('MoCuNotes-Zugänge', node('small', 'Letzte automatische Sicherung · ' +
    (last_backup ? new Date(last_backup).toLocaleString('de-AT') : 'noch keine')), form, list);
}

function showPasswordLink(result) {
  const link = input('link', result.link);
  link.readOnly = true;
  dialog('Einmal-Link zum Passwortsetzen',
    node('p', 'Kopiere den Link und gib ihn direkt an die Person weiter. Er gilt 24 Stunden.'),
    field('Einmal-Link', link),
    button('Link kopieren', async () => {
      await navigator.clipboard.writeText(result.link);
      notice('Link kopiert.');
    }),
    button('Zurück zu den Zugängen', showUsers));
  link.select();
}

function openPasswordForm(token) {
  const {form, submit} = formWithSubmit('Passwort setzen', async ({elements}) => {
    if (elements.password.value !== elements.confirmation.value) {
      throw new Error('Die Passwörter stimmen nicht überein.');
    }
    await api('auth/password', 'POST', {token, password: elements.password.value});
    location.reload();
  });
  const password = input('password', '', 'password');
  const confirmation = input('confirmation', '', 'password');
  for (const control of [password, confirmation]) {
    control.required = true;
    control.minLength = 10;
    control.maxLength = 128;
    control.autocomplete = 'new-password';
  }
  form.append(field('Neues Passwort', password), field('Passwort wiederholen', confirmation), submit);
  dialog('Passwort setzen', node('p', 'Wähle ein Passwort mit mindestens 10 Zeichen.'), form);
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
    download.href = new URL(path('calendars/' + calendar.id + '/ics', area), apiBase);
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

for (const element of document.querySelectorAll('[data-ui-icon]')) {
  element.append(icon(element.dataset.uiIcon));
}
const accountMenu = $('#account');
document.addEventListener('pointerdown', (event) => {
  if (!accountMenu.contains(event.target)) accountMenu.open = false;
});
accountMenu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && accountMenu.open) {
    accountMenu.open = false;
    accountMenu.querySelector('summary').focus();
  }
});
const modal = $('#dialog');
let backdropPointer = null;
function outsideDialog(event) {
  const bounds = modal.getBoundingClientRect();
  return event.target === modal && (event.clientX < bounds.left || event.clientX >= bounds.right ||
    event.clientY < bounds.top || event.clientY >= bounds.bottom);
}
modal.addEventListener('pointerdown', (event) => {
  backdropPointer = event.button === 0 && outsideDialog(event) ? event.pointerId : null;
});
modal.addEventListener('pointerup', (event) => {
  if (backdropPointer === event.pointerId && !outsideDialog(event)) backdropPointer = null;
});
modal.addEventListener('pointercancel', () => { backdropPointer = null; });
modal.addEventListener('click', (event) => {
  const dismiss = backdropPointer !== null && outsideDialog(event) && modal.classList.contains('entry-dialog');
  backdropPointer = null;
  if (dismiss) dismissDialog();
});
modal.addEventListener('cancel', (event) => {
  event.preventDefault();
  dismissDialog();
});
$('#dialog-close').addEventListener('click', dismissDialog);
modal.addEventListener('close', () => {
  backdropPointer = null;
  if (!modal.open) $('#dialog-body').replaceChildren();
});
async function afterInline(action) {
  if (await finishInline()) await action();
}
$('#new-area').addEventListener('click', () => guard(() => afterInline(createArea)));
$('#first-area').addEventListener('click', () => guard(createArea));
$('#new-entry').addEventListener('click', () => guard(() => editEntry()));
$('#members').addEventListener('click', () => guard(() => afterInline(showMembers)));
$('#area-appearance').addEventListener('click', () => guard(() => afterInline(() => areaForm(state.area))));
for (const [selector, open] of [['#manage-users', showUsers], ['#manage-tokens', showTokens]]) {
  $(selector).addEventListener('click', () => {
    accountMenu.open = false;
    accountMenu.querySelector('summary').focus();
    guard(() => afterInline(open));
  });
}
$('#login-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const {elements} = event.currentTarget;
  guard(async () => {
    await api('auth/login', 'POST', {username: elements.username.value, password: elements.password.value});
    location.reload();
  }, event.submitter);
});
$('#calendar-settings').addEventListener('click', () => guard(calendarSettings));
$('#logout').addEventListener('click', () => guard(() => afterInline(async () => { await api('logout', 'POST'); location.reload(); })));
$('#more').addEventListener('click', () => guard(() => afterInline(() => render(true)), $('#more')));
$('#filters').addEventListener('submit', (event) => {
  event.preventDefault();
  guard(() => afterInline(() => {
    state.filters = {q: $('#query').value, label: $('#label').value};
    return render();
  }));
});
$('#calendar-filter').addEventListener('change', (event) => { state.calendar = event.target.value; guard(render); });
for (const [selector, shift] of [['#previous-month', -1], ['#next-month', 1]]) {
  $(selector).addEventListener('click', () => guard(() => moveCalendar(shift)));
}
$('#calendar-today')?.addEventListener('click', () => guard(() => changeCalendarView(state.calendarMode, today())));
$('#calendar-modes')?.addEventListener('click', (event) => {
  const mode = event.target.closest('button')?.dataset.calendarMode;
  if (mode && mode !== state.calendarMode) guard(() => changeCalendarView(mode));
});
$('#views').addEventListener('click', (event) => {
  const view = event.target.closest('button')?.dataset.view;
  if (view) guard(() => afterInline(() => { state.view = view; return render(); }));
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) state.activity++;
  else refreshWorkspace();
});
window.addEventListener('focus', refreshWorkspace);

try {
  state.user = await api('me');
  state.calendarDate = today();
  $('#account-name').textContent = state.user.name;
  $('#manage-users').hidden = !state.user.admin;
  $('#account').hidden = false;
  $('#workspace').hidden = false;
  await loadAreaIcons().catch(() => {});
  await loadAreas();
  setInterval(refreshWorkspace, 15000);
} catch (error) {
  $('#welcome').hidden = false;
  if (!state.user && error.status === 503) {
    $('#welcome-title').textContent = 'MoCuNotes';
    $('#login-form').hidden = true;
  }
  if (error.status !== 401) {
    $('#welcome-message').textContent = error.message;
    $('#welcome-message').hidden = false;
  }
}
if (passwordLink !== null && !$('#login-form').hidden) openPasswordForm(passwordLink);
