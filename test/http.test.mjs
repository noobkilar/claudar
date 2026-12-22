import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer } from '../server/http.mjs';
import { HerdrError } from '../server/herdr.mjs';
import { useProfile } from '../server/profile.mjs';
import { createAccess } from '../server/access.mjs';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SECRET = 'a'.repeat(64);

async function startWith(extra) {
  return start({}, extra);
}

async function start({ herdr = {}, routes = {}, rows = null } = {}, extra = {}) {
  const hub = new EventEmitter();
  hub.rows = () => rows ?? ({ attended: [], unattended: [], total: { weighted: 0, unattendedWeighted: 0 }, herdrUp: true });
  hub.session = () => null;
  hub.sessionByPane = () => null;
  const calls = [];
  const fake = new Proxy(herdr, { get: (t, k) => t[k] ?? (async (...args) => calls.push([k, ...args])) });
  const state = { secret: SECRET, selected: null, addons: [], keepAlive: {} };
  const server = createServer({ hub, herdr: fake, state, saveState: () => {}, pageHtml: () => '<p>__CLAUDAR_SECRET__</p>', port: 0, extensionId: 'abc', routes, ...extra });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  server.claudarPort = port;
  const call = (path, { method = 'POST', body, headers = {} } = {}) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-claudar-secret': SECRET, origin: `http://127.0.0.1:${port}`, ...headers },
      body: body && JSON.stringify(body),
    });
  return { server, call, calls, port, hub };
}

test('the page carries the secret and the frame policy', async () => {
  const { server, port } = await start();
  const res = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), `<p>${SECRET}</p>`);
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'self' chrome-extension:\/\/abc/);
  server.close();
});

test('a browser gets the page only after giving the access code once', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'claudar-page-'));
  const access = createAccess({ stateDir, secret: SECRET });
  const code = readFileSync(join(stateDir, 'access-code'), 'utf8').trim();
  const { server, port } = await startWith({ access });
  const url = `http://127.0.0.1:${port}/?embed=side`;
  const type = (value) => fetch(url, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: value }) });
  try {
    const locked = await fetch(url);
    assert.equal(locked.status, 401);
    const form = await locked.text();
    assert.match(form, /<form method="post">/);
    assert.ok(!form.includes(SECRET) && !form.includes(code));
    const wrong = await type('AAAA-AAAA-AAAA');
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers.get('set-cookie'), null);
    const right = await type(code);
    assert.equal(right.status, 303);
    assert.equal(right.headers.get('location'), '/?embed=side');
    const open = await fetch(url, { headers: { cookie: right.headers.get('set-cookie').split(';')[0] } });
    assert.equal(open.status, 200);
    assert.equal(await open.text(), `<p>${SECRET}</p>`);
  } finally { server.close(); }
});

test('a secret of the right length but another byte length is refused', async () => {
  const { server, port } = await start();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/events?secret=${encodeURIComponent('é'.repeat(64))}`);
    assert.equal(res.status, 403);
  } finally { server.close(); }
});

test('prompt without the secret is 403', async () => {
  const { server, call } = await start();
  assert.equal((await call('/prompt', { body: { pane: 'w1:p1', text: 'x' }, headers: { 'x-claudar-secret': 'nope' } })).status, 403);
  server.close();
});

test('prompt from another Origin is 403', async () => {
  const { server, call } = await start();
  assert.equal((await call('/prompt', { body: { pane: 'w1:p1', text: 'x' }, headers: { origin: 'https://evil.example' } })).status, 403);
  server.close();
});

test('a foreign Host is 403', async () => {
  const { server, port } = await start();
  const { request } = await import('node:http');
  const status = await new Promise((resolve) => request({ host: '127.0.0.1', port, path: '/', headers: { host: 'evil.example:3020' } }, (res) => resolve(res.statusCode)).end());
  assert.equal(status, 403);
  server.close();
});

test('prompt with secret and Origin calls herdr.prompt with the exact text', async () => {
  const { server, call, calls } = await start({ rows: { attended: [{ pane: 'w1:p1', sessionId: 's1', status: 'idle' }], unattended: [], total: { weighted: 0, unattendedWeighted: 0 }, herdrUp: true } });
  const text = "l'été\n\"x\"";
  assert.equal((await call('/prompt', { body: { pane: 'w1:p1', sessionId: 's1', text } })).status, 204);
  assert.deepEqual(calls, [['prompt', 'w1:p1', text]]);
  server.close();
});

test('select focuses the pane in herdr', async () => {
  const { server, call, calls, hub } = await start();
  hub.session = (id) => ({ sessionId: id, pane: 'w1:p9', entries: [] });
  const res = await call('/select', { body: { sessionId: 's1' } });
  assert.equal(res.status, 204);
  assert.deepEqual(calls, [['focus', 'w1:p9']]);
  server.close();
});

test('agent_blocked from herdr answers 409 with the code', async () => {
  const { server, call } = await start({ rows: { attended: [{ pane: 'w1:p1', sessionId: 's1', status: 'idle' }], unattended: [], total: { weighted: 0, unattendedWeighted: 0 }, herdrUp: true }, herdr: { prompt: async () => { throw new HerdrError('agent_blocked', 'blocked'); } } });
  const res = await call('/prompt', { body: { pane: 'w1:p1', sessionId: 's1', text: 'x' } });
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { code: 'agent_blocked', message: 'blocked' });
  server.close();
});

test('a prompt for a session that is no longer live is refused, never typed into the pane', async () => {
  const { server, call, calls } = await start();
  const res = await call('/prompt', { body: { pane: 'w1:p1', sessionId: 'gone', text: 'x' } });
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { code: 'not_live' });
  assert.deepEqual(calls, []);
  server.close();
});

test('interrupt sends Escape', async () => {
  const { server, call, calls } = await start();
  assert.equal((await call('/interrupt', { body: { pane: 'w1:p1' } })).status, 204);
  assert.deepEqual(calls, [['sendKeys', 'w1:p1', ['Escape']]]);
  server.close();
});

test('events streams rows on connect', async () => {
  const { server, port } = await start();
  const controller = new AbortController();
  const res = await fetch(`http://127.0.0.1:${port}/events?secret=${SECRET}`, { signal: controller.signal });
  const reader = res.body.getReader();
  const { value } = await reader.read();
  assert.match(new TextDecoder().decode(value), /event: rows/);
  controller.abort();
  server.close();
  server.closeAllConnections();
});

test('can-ticket is 404', async () => {
  const { server, call } = await start();
  assert.equal((await call('/web/can-ticket', { method: 'GET' })).status, 404);
  server.close();
});

test('an extra route receives the parsed body', async () => {
  const { server, call } = await start({ routes: { 'POST /echo': async ({ body }) => ({ status: 200, json: body }) } });
  assert.deepEqual(await (await call('/echo', { body: { a: 1 } })).json(), { a: 1 });
  server.close();
});

test('display settings keep only known modes and come back in /state', async () => {
  const { server, call } = await start();
  const res = await call('/display', { body: { display: { tool_shell: 'hidden', thinking: 'open', reply: '<script>', 'bad key!': 'hidden' } } });
  assert.equal(res.status, 204);
  const state = await (await call('/state', { method: 'GET' })).json();
  assert.deepEqual(state.display, { tool_shell: 'hidden', thinking: 'open' });
  server.close();
});

test('the page frames local pages only, whatever the profile says', async (t) => {
  t.after(() => useProfile(null));
  useProfile({ reviewBoard: { url: 'http://board.example:3003/' } });
  const { server, port } = await start();
  t.after(() => server.close());
  const res = await fetch(`http://127.0.0.1:${port}/`);
  assert.match(res.headers.get('content-security-policy'), /frame-src http:\/\/127\.0\.0\.1:\* http:\/\/localhost:\*$/);
});

test('a pasted image is stored and served back with the secret in the query', async () => {
  const saved = [];
  const images = { save: (buffer, type) => { saved.push([buffer.length, type]); return { name: '0123456789abcdef.png', path: '/s/images/0123456789abcdef.png' }; }, read: (name) => (name === '0123456789abcdef.png' ? { buffer: Buffer.from('png'), type: 'image/png' } : null) };
  const { server, call, port } = await startWith({ images });
  const res = await call('/image', { body: { type: 'image/png', data: Buffer.alloc(2_000_000).toString('base64') } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { name: '0123456789abcdef.png', path: '/s/images/0123456789abcdef.png' });
  assert.deepEqual(saved, [[2_000_000, 'image/png']]);
  const img = await fetch(`http://127.0.0.1:${port}/image?name=0123456789abcdef.png&secret=${SECRET}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`http://127.0.0.1:${port}/image?name=0123456789abcdef.png`)).status, 403);
  assert.equal((await fetch(`http://127.0.0.1:${port}/image?name=nope.png&secret=${SECRET}`)).status, 404);
  server.close();
});

test('a subagent is found from the Agent call that launched it', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = mkdtempSync(join(tmpdir(), 'sub-'));
  const path = join(root, 's1.jsonl');
  writeFileSync(path, '');
  mkdirSync(join(root, 's1', 'subagents'), { recursive: true });
  writeFileSync(join(root, 's1', 'subagents', 'agent-abc.jsonl'), `${JSON.stringify({ type: 'assistant', timestamp: '2026-12-09T10:00:00Z', message: { content: [{ type: 'text', text: 'fini' }] } })}\n`);
  writeFileSync(join(root, 's1', 'subagents', 'agent-abc.meta.json'), JSON.stringify({ toolUseId: 'toolu_1', description: 'demo', finished: true }));
  const { server, port, hub } = await start();
  hub.session = (id) => (id === 's1' ? { sessionId: 's1', path } : null);
  const res = await fetch(`http://127.0.0.1:${port}/subagent?sessionId=s1&toolUseId=toolu_1`, { headers: { 'x-claudar-secret': SECRET } });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.id, 'abc');
  assert.deepEqual(body.entries.map((e) => e.text), ['fini']);
  server.close();
});

test('an attached file is stored by the file store', async () => {
  const files = { save: (buffer, name) => ({ name, path: `/s/files/0123456789abcdef/${name}`, size: buffer.length }) };
  const { server, call } = await startWith({ files });
  const res = await call('/file', { body: { name: 'notes.pdf', data: Buffer.from('pdf').toString('base64') } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { name: 'notes.pdf', path: '/s/files/0123456789abcdef/notes.pdf', size: 3 });
  server.close();
});

test('a prompt to a session waiting on a question is held by the outbox, and can be taken back', async () => {
  const { createOutbox } = await import('../server/outbox.mjs');
  const state = {};
  const outbox = createOutbox({ state, save: () => {}, herdr: { prompt: async () => {} } });
  const { server, call, hub, calls } = await startWith({ outbox });
  hub.rows = () => ({ attended: [{ sessionId: 's1', pane: 'w1:p1', status: 'blocked' }], unattended: [], total: { weighted: 0, unattendedWeighted: 0 }, herdrUp: true });
  const res = await call('/prompt', { body: { pane: 'w1:p1', sessionId: 's1', text: 'plus tard', draft: { value: 'plus tard', attached: [] } } });
  assert.equal(res.status, 202);
  const { held } = await res.json();
  assert.equal(held.text, 'plus tard');
  assert.equal(calls.length, 0);
  const taken = await call('/outbox/take', { body: { sessionId: 's1', id: held.id } });
  assert.deepEqual((await taken.json()).draft, { value: 'plus tard', attached: [] });
  assert.equal((await call('/outbox/take', { body: { sessionId: 's1', id: held.id } })).status, 404);
  server.close();
});

test('an addon aligned to the end keeps that in the saved layout', async () => {
  const { server, call } = await start();
  const res = await call('/layout', { body: { layout: { places: { stats: { dock: 'left', order: 0, isAtEnd: true }, rules: { dock: 'left', order: 1, isAtEnd: 'yes' } } } } });
  assert.equal(res.status, 204);
  const state = await (await call('/state', { method: 'GET' })).json();
  assert.deepEqual([state.layout.places.stats.isAtEnd, state.layout.places.rules.isAtEnd], [true, undefined]);
  server.close();
});

test('the addon layout is saved cleaned, and given back by /state', async () => {
  const { server, call } = await start();
  const res = await call('/layout', { body: { layout: { places: { stats: { dock: 'left', order: 0 }, 'bad key!': { dock: 'left' }, rules: { dock: 'moon', order: 1 } }, sizes: { left: 300, right: 'x' }, floats: { review: { x: 1, y: 2, w: 3, h: 4 }, stats: { x: 'a' } }, active: { left: 'stats', right: 7 }, second: { left: 'rules', right: 3 }, split: { left: 0.4, right: 5 } } } });
  assert.equal(res.status, 204);
  const state = await (await call('/state', { method: 'GET' })).json();
  assert.deepEqual(state.layout, { places: { stats: { dock: 'left', order: 0 } }, sizes: { left: 300 }, floats: { review: { x: 1, y: 2, w: 3, h: 4 } }, active: { left: 'stats' }, second: { left: 'rules' }, split: { left: 0.4 }, collapsed: {} });
  server.close();
});

test('the page knows its build, and the event stream says which build is current', async () => {
  let html = '<p>__CLAUDAR_BUILD__</p>';
  const { server, port } = await start({}, { pageHtml: () => html });
  const first = (await (await fetch(`http://127.0.0.1:${port}/`)).text()).slice(3, -4);
  assert.match(first, /^[0-9a-f]{12}$/);
  html = '<p>__CLAUDAR_BUILD__ v2</p>';
  const res = await fetch(`http://127.0.0.1:${port}/events?secret=${SECRET}`);
  const reader = res.body.getReader();
  let text = '';
  while (!text.includes('event: build')) text += new TextDecoder().decode((await reader.read()).value);
  const announced = JSON.parse(/event: build\ndata: (.+)\n/.exec(text)[1]).build;
  assert.match(announced, /^[0-9a-f]{12}$/);
  assert.notEqual(announced, first);
  reader.cancel();
  server.close();
});

test('interrupt refuses a session that is not working, and remote refuses one that is not at rest', async () => {
  const rowsWith = (status, isRemoteReachable = false) => ({ attended: [{ pane: 'w1:p1', sessionId: 's1', status, isRemoteReachable }], unattended: [], total: { weighted: 0, unattendedWeighted: 0 }, herdrUp: true });
  const { server, call, calls } = await start({ rows: rowsWith('blocked') });
  assert.equal((await call('/interrupt', { body: { pane: 'w1:p1' } })).status, 409);
  assert.equal((await call('/remote', { body: { pane: 'w1:p1', on: true } })).status, 409);
  assert.deepEqual(calls, []);
  server.close();
  const resting = await start({ rows: rowsWith('idle', true) });
  assert.equal((await resting.call('/remote', { body: { pane: 'w1:p1', on: true } })).status, 204);
  assert.deepEqual(resting.calls, [], 'already on: nothing typed');
  resting.server.close();
});

test('a prompt to a resting session with messages still held joins them instead of jumping ahead', async () => {
  const { createOutbox } = await import('../server/outbox.mjs');
  const state = {};
  const sent = [];
  const outbox = createOutbox({ state, save: () => {}, herdr: { prompt: async (pane, text) => { sent.push(text); } } });
  const { server, call, hub } = await startWith({ outbox });
  outbox.hold('s1', { text: 'avant', draft: { value: 'avant', attached: [] } });
  hub.rows = () => ({ attended: [{ sessionId: 's1', pane: 'w1:p1', status: 'done' }], unattended: [], total: { weighted: 0, unattendedWeighted: 0 }, herdrUp: true });
  const res = await call('/prompt', { body: { pane: 'w1:p1', sessionId: 's1', text: 'après' } });
  assert.equal(res.status, 202);
  assert.deepEqual(sent, ['avant\n\naprès']);
  assert.equal(state.outbox.s1, undefined);
  assert.equal((await res.json()).isHeld, false);
  server.close();
});

test('a command that opens a panel goes straight to a working session, ahead of the held messages; a question still holds it', async () => {
  const { createOutbox } = await import('../server/outbox.mjs');
  const state = {};
  const outbox = createOutbox({ state, save: () => {}, herdr: { prompt: async () => {} } });
  const { server, call, hub, calls } = await startWith({ outbox });
  outbox.hold('s1', { text: 'avant', draft: { value: 'avant', attached: [] } });
  let status = 'working';
  hub.rows = () => ({ attended: [{ sessionId: 's1', pane: 'w1:p1', status }], unattended: [], total: { weighted: 0, unattendedWeighted: 0 }, herdrUp: true });
  const usage = await call('/prompt', { body: { pane: 'w1:p1', sessionId: 's1', text: '/usage' } });
  assert.equal(usage.status, 200);
  assert.deepEqual(await usage.json(), { isPanel: true }, 'the page drops its bubble: a panel never reaches the transcript');
  assert.deepEqual(calls, [['prompt', 'w1:p1', '/usage']]);
  assert.equal((await call('/prompt', { body: { pane: 'w1:p1', sessionId: 's1', text: '/compact' } })).status, 202, 'a command that starts a turn waits');
  status = 'blocked';
  assert.equal((await call('/prompt', { body: { pane: 'w1:p1', sessionId: 's1', text: '/context' } })).status, 202, 'typed into a question it would answer it');
  assert.deepEqual(state.outbox.s1.map((x) => x.text), ['avant', '/compact', '/context']);
  server.close();
});

test('the extension reports a board title without the secret, and only that', async () => {
  const seen = [];
  const routes = { 'POST /boards/title': async ({ body }) => { seen.push(body); return { status: 204 }; }, 'POST /boards/add': async () => ({ json: [] }) };
  const { server, call } = await start({ routes });
  const asExtension = (path, id = 'abc') => call(path, { body: { url: 'https://claude.ai/artifact/x', title: 'T' }, headers: { 'x-claudar-secret': '', origin: `chrome-extension://${id}` } });
  assert.equal((await asExtension('/boards/title')).status, 204);
  assert.deepEqual(seen, [{ url: 'https://claude.ai/artifact/x', title: 'T' }]);
  assert.equal((await asExtension('/boards/title', 'other')).status, 403);
  assert.equal((await asExtension('/boards/add')).status, 403);
  server.close();
});

test('a forced prompt goes straight into a working session, past the held ones; a question still refuses it', async () => {
  const { createOutbox } = await import('../server/outbox.mjs');
  const state = {};
  const outbox = createOutbox({ state, save: () => {}, herdr: { prompt: async () => {} } });
  const { server, call, hub, calls } = await startWith({ outbox });
  outbox.hold('s1', { text: 'avant', draft: { value: 'avant', attached: [] } });
  let status = 'working';
  hub.rows = () => ({ attended: [{ sessionId: 's1', pane: 'w1:p1', status }], unattended: [], total: { weighted: 0, unattendedWeighted: 0 }, herdrUp: true });
  const res = await call('/prompt', { body: { pane: 'w1:p1', sessionId: 's1', text: 'maintenant', isForced: true } });
  assert.equal(res.status, 204);
  assert.deepEqual(calls.filter((c) => c[0] === 'prompt').map((c) => c[2]), ['maintenant']);
  assert.deepEqual(state.outbox.s1.map((x) => x.text), ['avant']);
  status = 'blocked';
  const refused = await call('/prompt', { body: { pane: 'w1:p1', sessionId: 's1', text: 'non', isForced: true } });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).code, 'agent_blocked');
  server.close();
});

test('a held message can be forced out while the session works, and stays held when it cannot go', async () => {
  const { createOutbox } = await import('../server/outbox.mjs');
  const state = {};
  const outbox = createOutbox({ state, save: () => {}, herdr: { prompt: async () => {} } });
  const { server, call, hub, calls } = await startWith({ outbox });
  const first = outbox.hold('s1', { text: 'un', draft: { value: 'un', attached: [] } });
  const second = outbox.hold('s1', { text: 'deux', draft: { value: 'deux', attached: [] } });
  let status = 'blocked';
  hub.rows = () => ({ attended: [{ sessionId: 's1', pane: 'w1:p1', status }], unattended: [], total: { weighted: 0, unattendedWeighted: 0 }, herdrUp: true });
  assert.equal((await call('/outbox/force', { body: { sessionId: 's1', id: second.id } })).status, 409);
  assert.equal(state.outbox.s1.length, 2);
  status = 'working';
  assert.equal((await call('/outbox/force', { body: { sessionId: 's1', id: second.id } })).status, 204);
  assert.deepEqual(calls.filter((c) => c[0] === 'prompt').map((c) => c[2]), ['deux']);
  assert.deepEqual(state.outbox.s1.map((x) => x.id), [first.id]);
  assert.equal((await call('/outbox/force', { body: { sessionId: 's1', id: second.id } })).status, 404);
  server.close();
});

test('the switch endpoint turns an optional addon on, refuses a built-in and an unknown id', async () => {
  const { createCatalog } = await import('../server/addons.mjs');
  const catalog = createCatalog({ state: { addonSwitches: { journal: false } }, save() {} });
  const { server, call } = await start({ routes: {} }, { catalog });
  assert.equal((await call('/addons/switch', { body: { id: 'journal', isOn: true } })).status, 204);
  assert.equal((await call('/addons/switch', { body: { id: 'tests', isOn: false } })).status, 400);
  assert.equal((await call('/addons/switch', { body: { id: 'nope', isOn: false } })).status, 404);
  const listed = await (await call('/addons/catalog', { method: 'GET' })).json();
  assert.ok(listed.addons.some((a) => a.id === 'journal' && a.isOn));
  server.close();
});

test('an installed addon serves its code without the secret and its routes with it', async () => {
  const { createCatalog } = await import('../server/addons.mjs');
  const { loadInstalled } = await import('../server/installed.mjs');
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'claudar-x-'));
  mkdirSync(join(dir, 'good'));
  writeFileSync(join(dir, 'good', 'addon.json'), JSON.stringify({ id: 'good', apiVersion: 1, name: 'Good', scope: 'global', web: 'web.js', server: 'server.mjs' }));
  writeFileSync(join(dir, 'good', 'web.js'), 'export default () => ({});\n');
  writeFileSync(join(dir, 'good', 'server.mjs'), 'export const activate = () => ({ routes: { "GET /count": async () => ({ json: { count: 2 } }) } });\n');
  const entries = await loadInstalled({ dir, isOn: () => true, contextFor: () => ({}) });
  const catalog = createCatalog({ state: { addonSwitches: {} }, save() {}, installed: () => entries });
  const { server, call, port } = await start({}, { catalog, installed: () => entries });
  const code = await fetch(`http://127.0.0.1:${port}/x/good/web.js`);
  assert.equal(code.status, 200);
  assert.match(code.headers.get('content-type'), /^text\/javascript/);
  assert.equal((await fetch(`http://127.0.0.1:${port}/x/good/count`)).status, 403);
  assert.equal((await fetch(`http://127.0.0.1:${port}/x/good/server.mjs`)).status, 403);
  assert.deepEqual(await (await call('/x/good/count', { method: 'GET' })).json(), { count: 2 });
  assert.equal((await call('/x/good/server.mjs', { method: 'GET' })).status, 404);
  catalog.switch('good', false);
  assert.equal((await fetch(`http://127.0.0.1:${port}/x/good/web.js`)).status, 404);
  assert.equal((await call('/x/good/count', { method: 'GET' })).status, 404);
  server.close();
});

test('a layout keeps an installed addon with a dash in its name', async () => {
  let saved = null;
  const { server, call } = await start({}, { saveState: (s) => { saved = s.layout; } });
  await call('/layout', { body: { layout: { places: { 'my-addon2': { dock: 'right', order: 1 } }, active: { right: 'my-addon2' } } } });
  assert.deepEqual(saved.places, { 'my-addon2': { dock: 'right', order: 1 } });
  assert.deepEqual(saved.active, { right: 'my-addon2' });
  server.close();
});

test('a restarted server announces another build for the same page, so open windows reload', async () => {
  const buildOfServer = async () => {
    const { server, call } = await startWith({ pageHtml: () => '<p>__CLAUDAR_BUILD__</p>' });
    const first = await (await call('/', { method: 'GET' })).text();
    const again = await (await call('/', { method: 'GET' })).text();
    server.close();
    assert.equal(first, again);
    return first;
  };
  assert.notEqual(await buildOfServer(), await buildOfServer());
});

const journalStub = () => {
  const seen = [];
  return { seen, handle: (req, res) => { seen.push(`${req.method} ${req.url}`); res.end('journal'); } };
};

test('the journal is behind the access cookie, not the page secret', async () => {
  const journal = journalStub();
  const access = createAccess({ stateDir: mkdtempSync(join(tmpdir(), 'http-journal-')), secret: SECRET });
  const { server, port } = await startWith({ journal, access });
  assert.equal((await fetch(`http://127.0.0.1:${port}/journal/`)).status, 401);
  const res = await fetch(`http://127.0.0.1:${port}/journal/api/days`, { headers: { cookie: access.setCookie().split(';')[0] } });
  assert.equal(await res.text(), 'journal');
  assert.deepEqual(journal.seen, ['GET /journal/api/days']);
  server.close();
});

test('another origin cannot change the journal', async () => {
  const journal = journalStub();
  const { server, port } = await startWith({ journal });
  const post = (origin) => fetch(`http://127.0.0.1:${port}/journal/api/answer`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: '{}' });
  assert.equal((await post('http://localhost:9999')).status, 403);
  assert.equal((await post(`http://127.0.0.1:${port}`)).status, 200);
  assert.deepEqual(journal.seen, ['POST /journal/api/answer']);
  server.close();
});

test('a switched off journal is not served', async () => {
  const journal = journalStub();
  const catalog = { isOn: (id) => id !== 'journal', list: () => ({ addons: [] }), switch: () => 'ok' };
  const { server, port } = await startWith({ journal, catalog });
  assert.equal((await fetch(`http://127.0.0.1:${port}/journal/`)).status, 404);
  assert.deepEqual(journal.seen, []);
  server.close();
});

test('a request is tracked by the loop watch until its response closes', async () => {
  const seen = [];
  const loopWatch = { track: (label) => { seen.push({ label, isEnded: false }); const entry = seen.at(-1); return () => { entry.isEnded = true; }; } };
  const { server, call } = await start({ routes: { 'GET /ping-test': async () => ({ json: { ok: true } }) } }, { loopWatch });
  try {
    const res = await call('/ping-test', { method: 'GET' });
    await res.text();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(seen, [{ label: 'GET /ping-test', isEnded: true }]);
  } finally {
    server.close();
  }
});
