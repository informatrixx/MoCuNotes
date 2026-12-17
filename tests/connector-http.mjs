import assert from 'node:assert/strict';
import worker from '../connector/worker.mjs';

const fetchApi = globalThis.fetch;
const origin = process.env.MOCU_TEST_ORIGIN;
globalThis.fetch = (url, options) => {
  const request = new URL(url);
  assert.equal(request.origin, 'https://notes.mocu.at');
  return fetchApi(origin + request.pathname + request.search, options);
};
const env = {MOCU_SITE_OWNER: 'fixture', MOCU_API_TOKEN: process.env.MOCU_TEST_TOKEN};
const area_id = process.env.MOCU_TEST_AREA;

async function tool(name, args) {
  const request = new Request('https://private-site.example/mcp', {method: 'POST',
    headers: {'oai-authenticated-user-id': 'fixture'},
    body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: args}}),
  });
  const reply = await (await worker.fetch(request, env)).json();
  assert.ok(reply.result?.structuredContent, JSON.stringify(reply));
  return reply.result.structuredContent;
}

const newAreaInput = {name: 'Adapter-Testbereich', operation_key: 'connector-area-demo'};
const newArea = await tool('create_area', newAreaInput);
const newAreaArgs = {area_id: newArea.id};
assert.equal(newArea.role, 'owner');
assert.deepEqual(await tool('create_area', newAreaInput), newArea);
assert.equal((await tool('list_areas', {})).items.filter(({id}) => id === newArea.id).length, 1);
assert.equal((await tool('list_calendars', newAreaArgs)).items.length, 1);
const calendarInput = {...newAreaArgs, name: 'Testkalender', operation_key: 'connector-calendar-demo'};
const calendar = await tool('create_calendar', calendarInput);
assert.deepEqual(await tool('create_calendar', calendarInput), calendar);
const calendarArgs = {...newAreaArgs, calendar_id: calendar.id};
const archived = await tool('update_calendar', {...calendarArgs, version: calendar.version, name: 'Umbenannt', archived: true});
assert.equal(archived.name, 'Umbenannt');
assert.equal(archived.archived, 1);
const restored = await tool('update_calendar', {...calendarArgs, version: archived.version, archived: false});
assert.equal(restored.archived, 0);
assert.equal((await tool('list_calendars', newAreaArgs)).items.length, 2);

const created = await tool('create_entry', {area_id, type: 'note', title: 'Aus ChatGPT-Adapter', operation_key: 'connector-http-demo'});
const entry_id = created.id;
let data = await tool('search_entries', {area_id, q: 'Aus ChatGPT-Adapter'});
assert.equal(data.items[0].id, entry_id);
await tool('update_entry', {area_id, entry_id, version: created.version, title: 'Geändert über Adapter'});
data = await tool('get_entry', {area_id, entry_id});
assert.equal(data.title, 'Geändert über Adapter');
await tool('archive_entry', {area_id, entry_id, version: data.version});
assert.equal((await tool('get_entry', {area_id, entry_id})).archived, true);
console.log('MCP-Adapter mit realer REST-API erfolgreich.');
