import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { boot, commit, write, sleep, until, REPO, SID, CATALOG, DEFAULT } from './addons-api-rig.mjs';

let rig;
const OPTIONAL = ['journal'];
const manifest = (id, extra = {}) => ({ id, apiVersion: 1, name: id, version: '1.0.0', scope: 'session', web: 'web.js', server: 'server.mjs', needs: [], ...extra });
const web = 'export default () => ({ render: () => null });';
const probe = `import { writeFileSync, appendFileSync } from 'node:fs';
export function activate(c) {
  const log = (w) => appendFileSync(c.dataDir + '/life.log', w + '\\n');
  log('activate');
  return { stop: () => log('stop'), routes: {
    'GET /context': async () => ({ json: {
      keys: Object.keys(c).sort(), rows: c.rows().map((r) => r.sessionId), session: c.session('${SID}')?.sessionId ?? null, unknown: c.session('nope'),
      lines: c.transcriptLines('${SID}').length, noLines: c.transcriptLines('nope'), config: c.config, dataDir: c.dataDir, draftsDir: c.draftsDir, journalDir: c.journalDir,
      core: Object.keys(c.core), worktrees: typeof await c.worktrees() } }),
    'POST /prompt': async ({ body }) => { await c.prompt(body.pane, body.text); },
    'POST /send': async ({ body }) => ({ json: await c.send(body.id, body.text) }),
    'POST /broadcast': async ({ body }) => { c.broadcast('ping', body); },
    'GET /text': async () => ({ text: 'hi', type: 'text/csv' }),
    'GET /nothing': async () => {},
    'GET /boom': async () => { throw new Error('boom'); },
    'GET /teapot': async () => ({ status: 418, json: { a: 1 } }),
  } };
}`;
const statusOf = async () => {
  const { attended, unattended } = (await rig.req('GET', '/state')).json.rows;
  return [...attended, ...unattended][0]?.status;
};
const files = (id, server = probe, extra) => ({ 'addon.json': manifest(id, extra), 'web.js': web, 'web/helper.js': 'export const a = 1;', 'server.mjs': server, 'secret.txt': 'no' });
const under = (prefix, set) => Object.fromEntries(Object.entries(set).map(([k, v]) => [`${prefix}/${k}`, v]));

before(async () => {
  rig = await boot();
  const cat = join(rig.repos, 'catalog');
  cpSync(join(REPO, 'test/fixtures/hello'), join(cat, 'hello'), { recursive: true });
  write(cat, {
    ...under('probe', { ...files('probe', probe, { i18n: 'web/en.json' }), 'web/en.json': '{"Bonjour":"Hello"}' }),
    ...under('broken', files('broken', 'export function activate() { throw new Error("cannot start"); }')),
    ...under('slow', files('slow', 'export function activate() { return new Promise(() => {}); }')),
    ...under('liar', files('other')),
    ...under('badapi', files('badapi', probe, { apiVersion: 2 })),
    ...under('linked', files('linked')),
    'marketplace.json': { name: 'test', addons: ['hello', 'probe', 'broken', 'slow', 'liar', 'badapi', 'linked'].map((id) => ({ id, path: id })).concat({ id: 'journal', path: 'x' }, { id: 'out', path: '../x' }) },
  });
  symlinkSync('/etc/hostname', join(cat, 'linked/leak'));
  commit(cat);
  await rig.start();
});
after(() => rig?.close());

const install = async (id) => {
  const p = await rig.page('/marketplace/preview', { catalog: CATALOG, id });
  if (p.status !== 200) return p;
  return rig.page('/marketplace/install', { token: p.json.token });
};

test('auth: secret, Host and Origin gate the addon routes', async () => {
  assert.equal((await rig.req('GET', '/addons/catalog', { auth: false })).status, 403);
  assert.equal((await rig.req('GET', '/addons/catalog', { headers: { 'x-claudar-secret': 'x'.repeat(64) } })).status, 403);
  assert.equal((await rig.req('GET', '/addons/catalog', { headers: { host: 'evil.test' } })).status, 403);
  assert.equal((await rig.req('POST', '/addons/switch', { body: { id: 'journal', isOn: true }, headers: { origin: 'http://evil.test' } })).status, 403);
  const mcp = readFileSync(join(rig.home, '.local/state/claudar/mcp-secret'), 'utf8').trim();
  assert.equal((await rig.req('GET', '/addons/catalog', { headers: { 'x-claudar-secret': mcp } })).status, 403);
  assert.equal((await rig.req('GET', '/addons/catalog')).status, 200);
});

test('catalog: built-ins, optionals and their fresh-install defaults', async () => {
  const { addons } = (await rig.req('GET', '/addons/catalog')).json;
  assert.equal(addons.filter((a) => a.origin === 'builtin' && a.isOn).length, 4);
  assert.deepEqual(addons.filter((a) => a.origin === 'optional').map((a) => a.id), OPTIONAL);
  assert.deepEqual(addons.filter((a) => a.origin === 'optional' && a.isOn).map((a) => a.id), ['journal']);
  assert.deepEqual(addons.filter((a) => a.error), []);
});

test('switch: refusals and input validation', async () => {
  assert.equal((await rig.switch('subagents', false)).status, 400);
  for (const id of ['nope', '', '../x', '__proto__', 'constructor', 'toString']) assert.equal((await rig.switch(id, true)).status, 404, id);
  assert.equal((await rig.req('POST', '/addons/switch', { raw: '{' })).status, 400);
  assert.equal((await rig.req('POST', '/addons/switch', { raw: 'null' })).status, 400, 'a null body is a client error');
});

test('switch: announced on /events and persisted across a restart', async () => {
  const ev = rig.events();
  await sleep(200);
  await rig.switch('journal', false);
  await sleep(200); ev.close();
  assert.ok(ev.seen.some((e) => e.event === 'addons'));
  await rig.stop(); await rig.start();
  assert.equal((await rig.card('journal')).isOn, false);
});

test('marketplace: catalogs, addresses and the page-only gate', async () => {
  assert.equal((await rig.req('POST', '/marketplace/catalogs', { body: { url: CATALOG } })).json.code, 'page_only');
  for (const url of ['file:///tmp/x', 'http://a.test/x', '--upload-pack=x', '/tmp/x']) assert.equal((await rig.page('/marketplace/catalogs', { url })).status, 400, url);
  assert.equal((await rig.page('/marketplace/catalogs', { url: 'https://unreachable.test/x.git' })).status, 400);
  assert.equal((await rig.page('/marketplace/catalogs', { url: CATALOG })).status, 204);
  assert.equal((await rig.page('/marketplace/catalogs', { url: CATALOG })).status, 400, 'twice');
  const { json } = await rig.req('GET', '/marketplace');
  assert.equal(json.canRestart, false);
  const cat = json.catalogs.find((c) => c.url === CATALOG);
  assert.deepEqual(cat.addons.map((a) => a.state), Array(7).fill('available'));
  assert.equal(cat.skipped.length, 2);
});

test('marketplace: refused previews leave nothing behind', async () => {
  for (const id of ['liar', 'badapi', 'linked', 'nope', 'journal']) {
    const r = await rig.page('/marketplace/preview', { catalog: CATALOG, id });
    assert.equal(r.status, 400, id);
  }
  assert.equal((await rig.page('/marketplace/install', { token: 'x' })).status, 400);
  assert.deepEqual(readdirSync(rig.addons).filter((n) => !n.startsWith('.sources')), []);
});

test('marketplace: install, then the addon serves at once', async () => {
  for (const id of ['hello', 'probe']) assert.deepEqual((await install(id)).json, { restart: 'none' }, id);
  assert.equal((await rig.card('probe')).isOn, true);
  assert.equal((await rig.req('GET', `/x/hello/count?sessionId=${SID}`)).json.count, 2);
});

test('/x/<id>/: only web code is public', async () => {
  assert.equal((await rig.req('GET', '/x/probe/web.js', { auth: false })).status, 200);
  assert.equal((await rig.req('GET', '/x/probe/web/helper.js', { auth: false })).status, 200);
  for (const p of ['server.mjs', 'addon.json', 'secret.txt', 'web/../server.mjs', 'web/%2e%2e/server.mjs', 'web/..%2fserver.mjs', 'context']) {
    const r = await rig.req('GET', `/x/probe/${p}`, { auth: false });
    assert.notEqual(r.status, 200, p);
  }
  assert.equal((await rig.req('GET', '/x/absent/web.js')).status, 404);
  assert.equal((await rig.req('GET', '/x/probe/constructor')).status, 404);
  assert.equal((await rig.req('POST', '/x/probe/send', { body: {}, headers: { origin: 'http://evil.test' } })).status, 403);
});

test('server contract: claudar.* reads', async () => {
  const c = (await rig.req('GET', '/x/probe/context')).json;
  assert.deepEqual([c.rows, c.session, c.unknown, c.lines, c.noLines], [[SID], SID, null, 3, []]);
  assert.equal(c.worktrees, 'object');
  assert.equal(c.dataDir, join(rig.home, '.local/state/claudar/addons/probe'));
  assert.equal(c.draftsDir, join(rig.home, '.local/state/claudar/drafts'));
  const doc = readFileSync(join(REPO, 'docs/addons.md'), 'utf8').split('## Server module')[1].split('## Shipped')[0];
  assert.deepEqual(c.keys.filter((k) => !new RegExp('`' + k + '[`(]').test(doc)), [], 'keys absent from docs/addons.md');
});

test('server contract: prompt, send (idle, working, unknown), broadcast, answers', async () => {
  rig.herdr.calls.length = 0;
  assert.equal((await rig.req('POST', '/x/probe/prompt', { body: { pane: 'w1:p1', text: 'typed' } })).status, 204);
  assert.deepEqual((await rig.req('POST', '/x/probe/send', { body: { id: SID, text: 'now' } })).json, { held: null });
  assert.deepEqual((await rig.req('POST', '/x/probe/send', { body: { id: 'nope', text: 'x' } })).json, { error: 'not_live' });
  const typed = () => rig.herdr.calls.filter((c) => c.method === 'agent.prompt').map((c) => c.params.text);
  assert.deepEqual(typed(), ['typed', 'now']);
  rig.herdr.status = 'working';
  await until(async () => await statusOf() === 'working');
  const held = (await rig.req('POST', '/x/probe/send', { body: { id: SID, text: 'later' } })).json;
  assert.ok(held.held, JSON.stringify(held)); assert.ok(!typed().includes('later'));
  rig.herdr.status = 'idle';
  await until(() => typed().includes('later'));
  const ev = rig.events(); await sleep(200);
  await rig.req('POST', '/x/probe/broadcast', { body: { n: 1 } }); await sleep(200); ev.close();
  assert.deepEqual(ev.seen.find((e) => e.event === 'addon')?.data, { id: 'probe', event: 'ping', data: { n: 1 } });
  const text = await rig.req('GET', '/x/probe/text');
  assert.deepEqual([text.text, text.headers['content-type']], ['hi', 'text/csv']);
  assert.equal((await rig.req('GET', '/x/probe/nothing')).status, 204);
  assert.deepEqual([(await rig.req('GET', '/x/probe/boom')).status, (await rig.req('GET', '/x/probe/teapot')).status], [500, 418]);
});

test('server contract: text left in the terminal is never typed over, send holds the message', async () => {
  rig.herdr.draft = 'half written'; rig.herdr.calls.length = 0;
  const typed = () => rig.herdr.calls.filter((c) => c.method === 'agent.prompt').map((c) => c.params.text);
  assert.equal((await rig.req('POST', '/x/probe/prompt', { body: { pane: 'w1:p1', text: 'over' } })).status, 409);
  const sent = (await rig.req('POST', '/x/probe/send', { body: { id: SID, text: 'after' } })).json;
  assert.deepEqual([sent.held?.text, sent.reason], ['after', 'terminal_draft']);
  assert.deepEqual(typed(), []);
  // The developer sends what was in the terminal: the session works, then rests.
  rig.herdr.draft = ''; rig.herdr.status = 'working';
  await until(async () => await statusOf() === 'working');
  rig.herdr.status = 'idle';
  await until(() => typed().includes('after'));
});

test('server contract: config comes from the profile section addons.<id>', async () => {
  write(rig.home, { '.config/claudar/profile.json': { addons: { probe: { k: 'v' } } } });
  await rig.stop(); await rig.start();
  assert.deepEqual((await rig.req('GET', '/x/probe/context')).json.config, { k: 'v' });
});

test('switching an installed addon stops and re-activates its module', async () => {
  const log = () => readFileSync(join(rig.home, '.local/state/claudar/addons/probe/life.log'), 'utf8').trim().split('\n');
  const n = log().length;
  await rig.switch('probe', false);
  assert.equal((await rig.req('GET', '/x/probe/context')).json.code, 'addon_off');
  assert.equal((await rig.req('GET', '/x/probe/web.js', { auth: false })).status, 404);
  assert.equal((await rig.req('GET', '/x/probe/web/en.json', { auth: false })).status, 200);
  assert.equal((await rig.req('GET', '/x/probe/web/helper.js', { auth: false })).status, 404);
  await rig.switch('probe', true);
  assert.equal((await rig.req('GET', '/x/probe/context')).status, 200);
  assert.deepEqual(log().slice(n), ['stop', 'activate']);
});

test('a throwing or hanging module is reported and Claudar keeps answering', async () => {
  await install('broken');
  assert.equal((await rig.card('broken')).error, 'cannot start');
  const t = Date.now(); await install('slow');
  assert.ok(Date.now() - t < 15_000);
  assert.match((await rig.card('slow')).error, /no answer/);
  assert.equal((await rig.req('GET', '/state')).status, 200);
});

test('marketplace: update of a server addon asks for a restart; remove', async () => {
  const cat = join(rig.repos, 'catalog');
  write(cat, { 'hello/addon.json': { ...JSON.parse(readFileSync(join(cat, 'hello/addon.json'), 'utf8')), version: '2.0.0' } });
  commit(cat);
  const list = (await rig.req('GET', '/marketplace?refresh=1')).json.catalogs.find((c) => c.url === CATALOG).addons;
  assert.equal(list.find((a) => a.id === 'hello').state, 'update');
  assert.deepEqual((await install('hello')).json, { restart: 'manual' });
  await rig.stop(); await rig.start();
  assert.equal((await rig.card('hello')).version, '2.0.0');
  const removed = await rig.page('/marketplace/remove', { id: 'hello' });
  assert.equal(removed.status, 200);
  assert.equal((await rig.req('GET', '/x/hello/web.js')).status, 404);
  assert.equal(await rig.card('hello'), undefined);
  for (const id of ['hello', '../x', 'journal']) assert.equal((await rig.page('/marketplace/remove', { id })).status, 400, id);
  assert.equal((await rig.page('/marketplace/catalogs/remove', { url: CATALOG })).status, 204);
  assert.ok(!(await rig.req('GET', '/marketplace')).json.catalogs.some((c) => c.url === CATALOG));
});

test('CLI: claudar addon list|off|on against the isolated instance', async () => {
  const cli = (...args) => new Promise((r) => execFile(join(REPO, 'bin/claudar'), ['addon', ...args], { env: rig.env }, (e, out, err) => r({ code: e?.code ?? 0, out: out + err })));
  const list = await cli('list'); assert.equal(list.code, 0, list.out);
  const off = await cli('off', 'probe'); assert.equal(off.code, 0, off.out);
  assert.equal((await rig.card('probe')).isOn, false);
  assert.equal((await cli('on', 'probe')).code, 0);
  assert.equal((await rig.card('probe')).isOn, true);
  assert.notEqual((await cli('off', 'subagents')).code, 0);
  assert.notEqual((await cli('on', 'nope')).code, 0);
});
