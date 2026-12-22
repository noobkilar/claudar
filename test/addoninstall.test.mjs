import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { stageAddon, placeAddon, recordOf } from '../server/addoninstall.mjs';
import { readSources, loadInstalled, replaceAddon } from '../server/installed.mjs';
import { fresh, repo, commit, addonFiles, cloneFrom } from './helpers-gitrepo.mjs';

const URL_A = 'https://example.invalid/a.git';
const staged = async (files, path = 'weather') => {
  const source = repo(files);
  const dir = fresh();
  return { source, dir, run: (extra) => stageAddon({ source: URL_A, path, dir, clone: cloneFrom({ [URL_A]: source }), isStrict: true, ...extra }) };
};

test('a folder of a repository is staged with the commit and tree it came from', async () => {
  const { dir, run } = await staged({ ...addonFiles('weather', {}, 'weather/'), 'README.md': 'x' });
  const s = await run();
  assert.equal(s.manifest.id, 'weather');
  assert.match(s.commit, /^[0-9a-f]{40}$/);
  assert.match(s.tree, /^[0-9a-f]{40}$/);
  assert.ok(existsSync(join(s.staging, 'web.js')));
  assert.ok(!existsSync(join(s.staging, 'README.md')));
  placeAddon({ ...s, dir, record: { source: URL_A, path: 'weather', commit: s.commit, tree: s.tree, catalog: null } });
  assert.deepEqual(readdirSync(dir).sort(), ['.sources.json', 'weather']);
  assert.equal(readSources(dir).weather.tree, s.tree);
  const [loaded] = await loadInstalled({ dir, isOn: () => false, contextFor: () => ({}) });
  assert.equal(loaded.source, URL_A);
});

test('a commit elsewhere in the repository leaves the folder’s tree unchanged', async () => {
  const { source, run } = await staged(addonFiles('weather', {}, 'weather/'));
  const first = await run();
  commit(source, { 'other/file': 'x' });
  const second = await run();
  assert.notEqual(second.commit, first.commit);
  assert.equal(second.tree, first.tree);
});

test('a symlink or a path leaving the repository is refused and leaves nothing behind', async () => {
  const { source, dir, run } = await staged(addonFiles('weather', {}, 'weather/'));
  symlinkSync('/etc/hostname', join(source, 'weather', 'leak'));
  commit(source, {});
  await assert.rejects(run(), /symlink/);
  await assert.rejects(run({ path: '../..' }), /path/);
  assert.deepEqual(readdirSync(dir), []);
});

test('a source recorded as a plain string still reads', () => {
  assert.deepEqual(recordOf('https://x/y.git'), { source: 'https://x/y.git', path: '', commit: null, tree: null, catalog: null });
  assert.equal(recordOf(undefined), null);
});

test('a manifest whose fields have the wrong type is refused', async () => {
  for (const extra of [{ needs: 'git' }, { needs: [1] }, { description: {} }, { version: 2 }, { icon: [] }]) {
    const { run } = await staged(addonFiles('weather', extra, 'weather/'));
    await assert.rejects(run(), new RegExp(Object.keys(extra)[0]), JSON.stringify(extra));
  }
});

test('reloading two addons at once keeps both', async () => {
  let list = [{ id: 'shipped', isShipped: true }];
  const waiting = [];
  const reload = (id) => replaceAddon({ id, get: () => list, set: (l) => { list = l; }, load: () => new Promise((r) => waiting.push(() => r({ id }))) });
  const both = [reload('one'), reload('two')];
  waiting.reverse().forEach((r) => r());
  await Promise.all(both);
  assert.deepEqual(list.map((a) => a.id).sort(), ['one', 'shipped', 'two']);
});
