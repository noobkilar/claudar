import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addonSettingsRoutes, settingsProblem, settingsView, valuesFrom } from '../server/addonsettings.mjs';

const declared = [
  { key: 'url', label: 'Address', type: 'url', default: 'http://localhost:6006', help: 'Where it runs.' },
  { key: 'limit', label: 'Limit', type: 'number' },
  { key: 'isLoud', label: 'Loud', type: 'boolean' },
  { key: 'mode', label: 'Mode', type: 'choice', options: ['a', 'b'], default: 'a' },
  { key: 'name', label: 'Name', type: 'text' },
];

test('a settings declaration is checked: types, unique keys, defaults of the right type, choices with options', () => {
  assert.equal(settingsProblem(declared), null);
  assert.equal(settingsProblem(undefined), null);
  assert.match(settingsProblem({}), /list/);
  assert.match(settingsProblem([{ key: 'Bad Key', label: 'x', type: 'text' }]), /key/);
  assert.match(settingsProblem([{ key: 'a', label: 'x', type: 'text' }, { key: 'a', label: 'y', type: 'text' }]), /twice/);
  assert.match(settingsProblem([{ key: 'a', label: 'x', type: 'colour' }]), /type/);
  assert.match(settingsProblem([{ key: 'a', type: 'text' }]), /label/);
  assert.match(settingsProblem([{ key: 'a', label: 'x', type: 'number', default: 'ten' }]), /default/);
  assert.match(settingsProblem([{ key: 'a', label: 'x', type: 'choice' }]), /options/);
  assert.match(settingsProblem([{ key: 'a', label: 'x', type: 'choice', options: ['a'], default: 'z' }]), /default/);
});

test('the view lists each setting with its saved value, null when none', () => {
  const view = settingsView({ settings: declared }, { url: 'http://box:6006', limit: 3 });
  assert.deepEqual(view.map((s) => [s.key, s.value]), [['url', 'http://box:6006'], ['limit', 3], ['isLoud', null], ['mode', null], ['name', null]]);
  assert.equal(view[0].help, 'Where it runs.');
  assert.deepEqual(view[3].options, ['a', 'b']);
});

test('values are checked against the declaration, and null clears a key', () => {
  assert.deepEqual(valuesFrom({ settings: declared }, { url: 'https://x.test', limit: 2, isLoud: true, mode: 'b', name: null }), { url: 'https://x.test', limit: 2, isLoud: true, mode: 'b', name: null });
  for (const [key, value] of [['url', 'ftp://x'], ['limit', 'two'], ['isLoud', 'yes'], ['mode', 'c'], ['name', 3], ['unknown', 'x']]) {
    assert.throws(() => valuesFrom({ settings: declared }, { [key]: value }), (err) => err.code === 'bad_value' && err.key === key, key);
  }
});

function world({ manifest = { settings: declared }, isOn = true } = {}) {
  const file = join(mkdtempSync(join(tmpdir(), 'claudar-addonsettings-')), 'profile.json');
  writeFileSync(file, JSON.stringify({ addons: { other: { x: 1 }, storybook: { url: 'http://old:1' } } }));
  const calls = [];
  const routes = addonSettingsRoutes({
    installed: () => [{ id: 'storybook', manifest }, { id: 'broken', manifest: null }],
    profileFile: file,
    savedOf: (id) => JSON.parse(readFileSync(file, 'utf8')).addons?.[id] ?? {},
    reload: async (id) => calls.push(`reload ${id}`),
    forgetProfile: () => calls.push('forget'),
  });
  const page = { headers: { 'sec-fetch-mode': 'cors' } };
  return { routes, calls, file, page, read: () => JSON.parse(readFileSync(file, 'utf8')) };
}

test('the form is read for an installed addon and refused for an unknown one', async () => {
  const w = world();
  const ok = await w.routes['GET /addons/settings']({ url: new URL('http://x/addons/settings?id=storybook') });
  assert.equal(ok.json.settings.find((s) => s.key === 'url').value, 'http://old:1');
  assert.equal((await w.routes['GET /addons/settings']({ url: new URL('http://x/addons/settings?id=nope') })).status, 404);
  assert.equal((await w.routes['GET /addons/settings']({ url: new URL('http://x/addons/settings?id=broken') })).status, 404);
});

test('saving writes only that addon\'s section, clears null keys, and runs the addon again', async () => {
  const w = world();
  const res = await w.routes['POST /addons/settings']({ req: w.page, body: { id: 'storybook', values: { url: 'https://sb.test', limit: 5, mode: null } } });
  assert.equal(res.json.settings.find((s) => s.key === 'url').value, 'https://sb.test');
  assert.deepEqual(w.read().addons, { other: { x: 1 }, storybook: { url: 'https://sb.test', limit: 5 } });
  assert.deepEqual(w.calls, ['forget', 'reload storybook']);
});

test('clearing every key removes the section', async () => {
  const w = world();
  await w.routes['POST /addons/settings']({ req: w.page, body: { id: 'storybook', values: { url: null } } });
  assert.deepEqual(w.read().addons, { other: { x: 1 } });
});

test('a bad value is a 400 and writes nothing; a call not from the page is a 403', async () => {
  const w = world();
  const bad = await w.routes['POST /addons/settings']({ req: w.page, body: { id: 'storybook', values: { url: 'ftp://x' } } });
  assert.deepEqual([bad.status, bad.json.code, bad.json.key], [400, 'bad_value', 'url']);
  assert.equal(w.read().addons.storybook.url, 'http://old:1');
  assert.equal((await w.routes['POST /addons/settings']({ req: { headers: {} }, body: { id: 'storybook', values: {} } })).status, 403);
});
