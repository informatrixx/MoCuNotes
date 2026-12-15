import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../connector/worker.mjs';

async function rpc(method, params, caller = 'owner', env = {}) {
  const request = new Request('https://private-site.example/mcp', {method: 'POST',
    headers: {'oai-authenticated-user-id': caller},
    body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
  });
  return (await worker.fetch(request, env)).json();
}

test('discovery and tool annotations', async () => {
  const {result} = await rpc('server/discover');
  assert.deepEqual(result.supportedVersions, ['2026-07-28']);
  const list = (await rpc('tools/list')).result.tools;
  assert.equal(list.find(({name}) => name === 'search_entries').annotations.readOnlyHint, true);
  assert.equal(list.find(({name}) => name === 'update_entry').annotations.readOnlyHint, false);
});

test('wrong caller and wrong argument cannot send an upstream request', async () => {
  const env = {MOCU_SITE_OWNER: 'owner', MOCU_API_TOKEN: 'mcn_' + 'a'.repeat(64)};
  const original = globalThis.fetch;
  globalThis.fetch = () => assert.fail('Unexpected upstream fetch');
  try {
    assert.equal((await rpc('tools/call', {name: 'list_areas'}, 'other', env)).result.isError, true);
    assert.equal((await rpc('tools/call', {
      name: 'get_entry', arguments: {area_id: '../../tokens', entry_id: 'a'.repeat(32)},
    }, 'owner', env)).error.code, -32602);
  } finally {
    globalThis.fetch = original;
  }
});
