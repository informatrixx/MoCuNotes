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

test('area lookup uses a supported redirect mode and refuses redirects', async () => {
  const env = {MOCU_SITE_OWNER: 'owner', MOCU_API_TOKEN: 'mcn_' + 'a'.repeat(64)};
  const original = globalThis.fetch;
  const upstreamRequests = [];
  let upstreamResponse = Response.json({items: [{id: 'area', name: 'Test'}]});
  globalThis.fetch = async (url, options) => {
    upstreamRequests.push({url, redirect: options.redirect});
    return upstreamResponse;
  };
  try {
    const params = {name: 'list_areas', arguments: {}};
    const lookup = (await rpc('tools/call', params, 'owner', env)).result;
    assert.deepEqual(lookup.structuredContent, {items: [{id: 'area', name: 'Test'}]});

    upstreamResponse = Response.redirect('https://other.example/areas');
    const redirected = (await rpc('tools/call', params, 'owner', env)).result;
    assert.equal(redirected.isError, true);
    assert.match(redirected.content[0].text, /unexpected redirect/);
    assert.deepEqual(upstreamRequests, Array.from({length: 2}, () => ({
      url: 'https://notes.mocu.at/api/v1/areas',
      redirect: 'manual',
    })));
  } finally {
    globalThis.fetch = original;
  }
});

test('selected attachment returns one MCP image, list only returns metadata', async () => {
  const env = {MOCU_SITE_OWNER: 'owner', MOCU_API_TOKEN: 'mcn_' + 'a'.repeat(64)};
  const original = globalThis.fetch;
  const args = {area_id:'a'.repeat(32), entry_id:'b'.repeat(32)};
  const attachment_id = 'c'.repeat(32);
  const items = [{id: attachment_id, name:'photo.jpg', size:3, preview:1}];
  const base = 'https://notes.mocu.at/api/v1/areas/' + args.area_id + '/entries/' + args.entry_id + '/attachments';
  globalThis.fetch = async url => {
    if (url === base) return Response.json({items});
    assert.equal(url, base + '/' + attachment_id + '/image');
    return new Response(new Uint8Array([255,216,255]), {headers:{'Content-Type':'image/jpeg'}});
  };
  try {
    const list = await rpc('tools/call', {name:'list_attachments', arguments:args}, 'owner', env);
    assert.deepEqual(list.result.structuredContent.items, items);
    const image = await rpc('tools/call', {name:'get_attachment_image', arguments:{...args, attachment_id}}, 'owner', env);
    assert.deepEqual(image.result.content, [{type:'image', mimeType:'image/jpeg', data:'/9j/'}]);
  } finally {
    globalThis.fetch = original;
  }
});
