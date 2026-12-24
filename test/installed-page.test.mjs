import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadInstalledAddons, addonEventBus, needsReload, shelved } from '../web/installed.js';

const catalog = (extra = {}) => ({ addons: [{ id: 'stats', origin: 'builtin', isOn: true }, { id: 'hello', origin: 'installed', isOn: true, name: 'Hello', description: 'Counts.', icon: 'M4 12h16', scope: 'session', webPath: '/x/hello/web.js', error: null, ...extra }] });
const context = (calls = []) => ({ el: (tag, attrs, ...children) => ({ tag, attrs, children }), call: async (...args) => calls.push(args), bus: addonEventBus(), services: {} });

test('a good module gives one entry that renders its node and calls its own routes', async () => {
  const calls = [];
  let claudar = null;
  const node = { isNode: true };
  const [entry, ...rest] = await loadInstalledAddons(catalog(), { context: context(calls), importer: async (path) => ({ default: (c) => { assert.equal(path, '/x/hello/web.js'); claudar = c; return { render: () => node }; } }) });
  assert.equal(rest.length, 0);
  assert.deepEqual([entry.key, entry.label, entry.desc, entry.scope, entry.icon, entry.error], ['hello', 'Hello', 'Counts.', 'session', 'M4 12h16', null]);
  assert.equal(entry.render().children[0], node);
  assert.equal(entry.render().attrs['data-addon'], 'hello');
  await claudar.api.get('/count');
  await claudar.api.post('/bump', { by: 1 });
  assert.deepEqual(calls, [['GET', '/x/hello/count'], ['POST', '/x/hello/bump', { by: 1 }]]);
});

test('a module that fails to load, register or render says why instead of breaking the page', async () => {
  const importers = [
    async () => { throw new Error('no module'); },
    async () => ({ default: () => { throw new Error('no register'); } }),
    async () => ({ default: () => ({ render: () => { throw new Error('no render'); } }) }),
  ];
  for (const [i, importer] of importers.entries()) {
    const [entry] = await loadInstalledAddons(catalog(), { context: context(), importer });
    assert.match(JSON.stringify(entry.render()), [/no module/, /no register/, /no render/][i]);
  }
});

test('a switched off or broken addon is listed without its code being imported', async () => {
  const importer = async () => assert.fail('imported');
  const [off] = await loadInstalledAddons(catalog({ isOn: false }), { context: context(), importer });
  const [broken] = await loadInstalledAddons(catalog({ error: 'bad manifest', webPath: null }), { context: context(), importer });
  assert.deepEqual([off.wasSkipped, broken.wasSkipped, broken.error], [true, true, 'bad manifest']);
});

test('events reach the addon they are for, a failing listener stops nobody', () => {
  const bus = addonEventBus();
  const seen = [];
  bus.on('a', 'tick', () => { throw new Error('boom'); });
  bus.on('a', 'tick', (d) => seen.push(`a${d}`));
  bus.on('b', 'tick', (d) => seen.push(`b${d}`));
  bus.emit('a', 'tick', 1);
  bus.emitAll('tick', 2);
  assert.deepEqual(seen, ['a1', 'a2', 'b2']);
});

test('the page reloads for an addon whose code it never tried to import, and only then', async () => {
  const importer = async () => ({ default: () => ({ render: () => null }) });
  const load = (extra) => loadInstalledAddons(catalog(extra), { context: context(), importer });
  assert.equal(needsReload(catalog(), await load()), false);
  assert.equal(needsReload(catalog(), await load({ isOn: false })), true);
  assert.equal(needsReload(catalog(), await load({ error: 'restart first', webPath: null })), true);
  assert.equal(needsReload(catalog(), []), true);
  assert.equal(needsReload(catalog({ isOn: false }), []), false);
  assert.equal(needsReload({ addons: [] }, await load()), true);
  const [broken] = await loadInstalledAddons(catalog(), { context: context(), importer: async () => { throw new Error('x'); } });
  assert.equal(needsReload(catalog(), [broken]), false);
});

test('a card names what the addon needs', async () => {
  const [entry] = await loadInstalledAddons(catalog({ needs: ['gh', 'jq'], isOn: false }), { context: context() });
  assert.equal(entry.needs, 'gh, jq');
});

test('each addon gets its own badge and switch, and a section it built itself is not wrapped again', async () => {
  const seen = [];
  const own = { isNode: true, getAttribute: (name) => (name === 'data-addon' ? 'hello' : null) };
  const services = { setBadge: (key, n) => seen.push(`${key}:${n}`), isOn: (key) => key === 'hello' };
  let claudar = null;
  const [entry] = await loadInstalledAddons(catalog(), { context: { ...context(), services }, importer: async () => ({ default: (c) => { claudar = c; return { render: () => own }; } }) });
  claudar.setBadge(3);
  assert.deepEqual([seen, claudar.isOn(), entry.render() === own], [['hello:3'], true, true]);
});

test('a shipped addon keeps its place in the list, one installed apart comes last', () => {
  const keys = shelved([{ key: 'stats' }, { key: 'tests' }, { key: 'hello' }, { key: 'effects' }, { key: 'subagents' }]).map((a) => a.key);
  assert.deepEqual(keys, ['stats', 'subagents', 'effects', 'tests', 'hello']);
});

test('show brings this addon forward for the session it names, and nothing while it is off', async () => {
  const seen = [];
  const services = { show: (key, sessionId) => seen.push([key, sessionId]) };
  let claudar = null;
  await loadInstalledAddons(catalog(), { context: { ...context(), services }, importer: async () => ({ default: (c) => { claudar = c; return { render: () => ({}) }; } }) });
  claudar.show('s1');
  claudar.show();
  assert.deepEqual(seen, [['hello', 's1'], ['hello', undefined]]);
});

test('an addon with a dictionary hands it to the page translation, loaded or not, so its card reads in the interface language', async () => {
  const added = [];
  const fetched = [];
  const item = { id: 'hello', origin: 'installed', isOn: true, name: 'Hello', description: 'd', icon: 'M4 12h16', scope: 'session', webPath: '/x/hello/web.js', i18nPath: '/x/hello/web/en.json', needs: [], error: null };
  const services = { addDictionary: (entries) => added.push(entries) };
  const fetchJson = async (path) => { fetched.push(path); return { Bonjour: 'Hello' }; };
  await loadInstalledAddons({ addons: [item] }, { context: { ...context(), services }, importer: async () => ({ default: () => ({ render: () => ({}) }) }), fetchJson });
  assert.deepEqual([fetched, added], [['/x/hello/web/en.json'], [{ Bonjour: 'Hello' }]]);
  added.length = 0;
  await loadInstalledAddons({ addons: [{ ...item, isOn: false }] }, { context: { ...context(), services }, importer: async () => assert.fail('imported'), fetchJson });
  assert.deepEqual(added, [{ Bonjour: 'Hello' }]);
});

test('an addon may give a control for the page header, and a failing one gives none', async () => {
  const node = { isNode: true };
  const [good] = await loadInstalledAddons(catalog(), { context: context(), importer: async () => ({ default: () => ({ render: () => node, topControl: () => node }) }) });
  assert.equal(good.topControl(), node);
  const [broken] = await loadInstalledAddons(catalog(), { context: context(), importer: async () => ({ default: () => ({ render: () => node, topControl: () => { throw new Error('x'); } }) }) });
  assert.equal(broken.topControl(), null);
  const [plain] = await loadInstalledAddons(catalog(), { context: context(), importer: async () => ({ default: () => ({ render: () => node }) }) });
  assert.equal(plain.topControl, undefined);
});

test('a module that says it is live is redrawn in place when entries arrive', async () => {
  const importer = (live) => async () => ({ default: () => ({ render: () => ({}), ...(live && { live: true }) }) });
  const [plain] = await loadInstalledAddons(catalog(), { context: context(), importer: importer(false) });
  const [followed] = await loadInstalledAddons(catalog(), { context: context(), importer: importer(true) });
  assert.deepEqual([plain.isLive, followed.isLive], [false, true]);
});

test('linkFor is passed on, and one that throws answers null', async () => {
  const load = async (linkFor) => (await loadInstalledAddons(catalog(), { context: context(), importer: async () => ({ default: () => ({ render: () => null, linkFor }) }) }))[0];
  assert.equal((await load((url) => `${url}?x`)).linkFor('https://a.example'), 'https://a.example?x');
  assert.equal((await load(() => { throw new Error('x'); })).linkFor('https://a.example'), null);
  assert.equal((await load(undefined)).linkFor, undefined);
});

test('the footer functions are passed on, and one that throws says nothing', async () => {
  const load = async (made) => (await loadInstalledAddons(catalog(), { context: context(), importer: async () => ({ default: () => ({ render: () => null, ...made }) }) }))[0];
  const good = await load({ sessionLine: () => ({ chips: [] }), coversNotice: (text) => text === 'mine' });
  assert.deepEqual([good.sessionLine(), good.coversNotice('mine'), good.coversNotice('x')], [{ chips: [] }, true, false]);
  const none = await load({});
  assert.deepEqual([none.sessionLine, none.coversNotice], [undefined, undefined]);
  const boom = () => { throw new Error('boom'); };
  const { error } = console;
  console.error = () => {};
  try {
    const bad = await load({ sessionLine: boom, coversNotice: boom });
    assert.deepEqual([bad.sessionLine(), bad.coversNotice('x')], [null, false]);
  } finally { console.error = error; }
});
