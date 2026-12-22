import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createMarketplaces, isWebSource, DEFAULT_CATALOG } from '../server/marketplaces.mjs';
import { stageAddon, placeAddon } from '../server/addoninstall.mjs';
import { fresh, repo, commit, addonFiles, cloneFrom } from './helpers-gitrepo.mjs';

const CAT = 'https://example.invalid/catalog.git';
const EXT = 'https://example.invalid/weather.git';
const listing = (addons, name = 'Mine') => ({ 'marketplace.json': JSON.stringify({ name, addons }) });

function world(addons) {
  const remotes = {
    [DEFAULT_CATALOG]: repo(listing([], 'Official')),
    [CAT]: repo({ ...listing(addons), ...addonFiles('hello-x', {}, 'hello-x/') }),
    [EXT]: repo(addonFiles('weather')),
  };
  const state = {};
  const addonsDir = fresh();
  let time = 0;
  const markets = createMarketplaces({ stateDir: fresh(), addonsDir, state, save: () => {}, clone: cloneFrom(remotes), now: () => time });
  return { remotes, state, addonsDir, markets, later: () => { time += 11 * 60_000; } };
}

const ENTRIES = [{ id: 'hello-x', name: 'Hello', path: 'hello-x' }, { id: 'weather', name: 'Weather', source: EXT }];

test('the default catalog is always listed, added ones follow, with their entries resolved', async () => {
  const w = world(ENTRIES);
  await w.markets.addCatalog(CAT);
  const [first, second] = await w.markets.list();
  assert.equal(first.url, DEFAULT_CATALOG);
  assert.equal(first.isDefault, true);
  assert.equal(second.name, 'Mine');
  assert.deepEqual(second.addons.map((a) => [a.id, a.source, a.path, a.state]), [['hello-x', CAT, 'hello-x', 'available'], ['weather', EXT, '', 'available']]);
  assert.deepEqual(w.state.marketplaces, [CAT]);
  w.markets.removeCatalog(CAT);
  assert.equal((await w.markets.list()).length, 1);
});

test('only the default catalog is called Claudar Official, another one claiming it is shown by its address', async () => {
  const w = world(ENTRIES);
  const [official] = await w.markets.list();
  assert.deepEqual([official.name, official.isOfficial], ['Claudar Official', true]);
  w.remotes[CAT] = repo({ ...listing(ENTRIES, 'Claudar  Official'), ...addonFiles('hello-x', {}, 'hello-x/') });
  await w.markets.addCatalog(CAT);
  const [, other] = await w.markets.list();
  assert.deepEqual([other.name, other.isOfficial], [CAT, false]);
});

test('a bad entry is named and left out, the others stay', async () => {
  const w = world([...ENTRIES, { id: 'subagents', path: 'x' }, { id: 'two', path: 'a', source: EXT }, { id: 'local', source: '/tmp/x' }, { id: 'up', path: '../x' }]);
  await w.markets.addCatalog(CAT);
  const [, mine] = await w.markets.list();
  assert.deepEqual(mine.addons.map((a) => a.id), ['hello-x', 'weather']);
  assert.equal(mine.skipped.length, 4);
});

test('an entry of the catalog repository carries what its manifest declares, an external one carries nothing', async () => {
  const extra = { version: '2.1.0', icon: 'chart', needs: ['git'], rules: ['rules/hello.md'], skills: ['skills/greet'], bin: ['bin/hello'], settings: [{ key: 'a' }] };
  const w = world(ENTRIES);
  w.remotes[CAT] = repo({ ...listing(ENTRIES), ...addonFiles('hello-x', extra, 'hello-x/') });
  await w.markets.addCatalog(CAT);
  const [, mine] = await w.markets.list();
  assert.deepEqual(mine.addons[0].facts, { version: '2.1.0', icon: 'chart', needs: ['git'], gives: { rules: ['hello.md'], skills: ['greet'], bin: ['hello'] }, hasWeb: true, hasSettings: true });
  assert.equal(mine.addons[1].facts, null);
});

test('an address that is not a web git address is refused', async () => {
  for (const bad of ['/tmp/x', 'ext::sh -c id', 'file:///x', '-oProxyCommand=x@h:p', 'http://x/y']) assert.equal(isWebSource(bad), false, bad);
  for (const good of ['https://github.com/a/b.git', 'ssh://git@host/a.git', 'git@github.com:a/b.git']) assert.equal(isWebSource(good), true, good);
  await assert.rejects(world([]).markets.addCatalog('/tmp/x'), /adresse/);
});

test('an installed addon offers an update only when its folder changed, and another source offers none', async () => {
  const w = world([...ENTRIES, { id: 'twin', path: 'hello-x' }]);
  await w.markets.addCatalog(CAT);
  const clone = cloneFrom(w.remotes);
  const s = await stageAddon({ source: CAT, path: 'hello-x', dir: w.addonsDir, clone, isStrict: true });
  placeAddon({ ...s, dir: w.addonsDir, record: { source: CAT, path: 'hello-x', commit: s.commit, tree: s.tree, catalog: CAT } });
  const stateOf = async () => (await w.markets.list())[1].addons.find((a) => a.id === 'hello-x').state;
  assert.equal(await stateOf(), 'installed');
  commit(w.remotes[CAT], { 'hello-x/web.js': 'export default () => ({ changed: true });\n' });
  assert.equal(await stateOf(), 'installed');
  w.later();
  assert.equal(await stateOf(), 'update');
});

test('a catalog that cannot be fetched again keeps its last copy and says so', async () => {
  const w = world(ENTRIES);
  await w.markets.addCatalog(CAT);
  await w.markets.list();
  delete w.remotes[CAT];
  const [, mine] = await w.markets.list({ isForced: true });
  assert.equal(mine.addons.length, 2);
  assert.match(mine.error, /unreachable/);
});

test('a marketplace.json that is a symlink is not read', async () => {
  const w = world([]);
  rmSync(join(w.remotes[CAT], 'marketplace.json'));
  symlinkSync('/etc/hostname', join(w.remotes[CAT], 'marketplace.json'));
  commit(w.remotes[CAT], {});
  await assert.rejects(w.markets.addCatalog(CAT), /symlink/);
});

test('a path written another way still names the same folder', async () => {
  const w = world([{ id: 'hello-x', path: './hello-x//' }, { id: 'root', path: '.' }]);
  await w.markets.addCatalog(CAT);
  const [, mine] = await w.markets.list();
  assert.deepEqual(mine.addons.map((a) => a.path), ['hello-x', '']);
});

test('an addon that was switched on and is no longer installed is marked as one the developer used', async () => {
  const w = world(ENTRIES);
  w.state.addonSwitches = { 'hello-x': true, weather: false };
  await w.markets.addCatalog(CAT);
  const [, mine] = await w.markets.list();
  assert.deepEqual(mine.addons.map((a) => [a.id, a.state, a.wasUsed]), [['hello-x', 'available', true], ['weather', 'available', false]]);
});

test('an entry may say its scope, session or global, and nothing else is kept', async () => {
  const w = world([{ id: 'hello-x', name: 'Hello', path: 'hello-x', scope: 'global' }, { id: 'weather', name: 'Weather', source: EXT, scope: 'everywhere' }]);
  await w.markets.addCatalog(CAT);
  const [, second] = await w.markets.list();
  assert.deepEqual(second.addons.map((a) => [a.id, a.scope]), [['hello-x', 'global'], ['weather', null]]);
});
