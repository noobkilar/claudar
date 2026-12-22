import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { givenBy, layerAddons, loadInstalled, readManifest, startAddon, stopAddon, webFile } from '../server/installed.mjs';

function addon(root, folder, { manifest = {}, server = null, raw = null } = {}) {
  const dir = join(root, folder);
  mkdirSync(join(dir, 'web'), { recursive: true });
  writeFileSync(join(dir, 'addon.json'), raw ?? JSON.stringify({ id: folder, apiVersion: 1, name: folder, version: '1.0.0', description: 'd', scope: 'session', web: 'web.js', ...(server === null ? {} : { server: 'server.mjs' }), ...manifest }));
  writeFileSync(join(dir, 'web.js'), 'export default () => ({});\n');
  writeFileSync(join(dir, 'web', 'part.js'), 'export const a = 1;\n');
  if (server !== null) writeFileSync(join(dir, 'server.mjs'), server);
  return dir;
}
const fresh = () => mkdtempSync(join(tmpdir(), 'claudar-addons-'));
const GOOD = 'export const activate = () => ({ routes: { "GET /count": async () => ({ json: { count: 2 } }) } });\n';

test('a broken addon is reported, the others load', async () => {
  const dir = fresh();
  addon(dir, 'good', { server: GOOD });
  addon(dir, 'bad', { raw: '{' });
  addon(dir, 'boom', { server: 'export const activate = () => { throw new Error("nope"); };\n' });
  addon(dir, 'subagents');
  addon(dir, 'v2', { manifest: { apiVersion: 2 } });
  addon(dir, 'other', { manifest: { id: 'elsewhere' } });
  const all = await loadInstalled({ dir, isOn: () => true, contextFor: () => ({}) });
  assert.equal(all.find((a) => a.id === 'good').error, null);
  assert.ok(all.find((a) => a.id === 'good').routes['GET /count']);
  for (const id of ['bad', 'boom', 'subagents', 'v2', 'other']) assert.ok(all.find((a) => a.id === id).error, id);
});

test('a switched off addon keeps its server module unloaded', async () => {
  const dir = fresh();
  addon(dir, 'boom', { server: 'throw new Error("imported");\n' });
  const [entry] = await loadInstalled({ dir, isOn: () => false, contextFor: () => ({}) });
  assert.deepEqual([entry.error, entry.routes], [null, {}]);
});

test('no addons folder, no addons', async () => {
  assert.deepEqual(await loadInstalled({ dir: join(fresh(), 'absent'), isOn: () => true, contextFor: () => ({}) }), []);
});

test('only the web entry and web/ are served', () => {
  const root = fresh();
  const dir = addon(root, 'good', { server: GOOD });
  writeFileSync(join(root, 'secret.js'), 'x');
  symlinkSync(join(root, 'secret.js'), join(dir, 'web', 'link-outside'));
  symlinkSync(join(dir, 'server.mjs'), join(dir, 'web', 'link-server'));
  const good = { dir, manifest: readManifest(dir).manifest };
  assert.ok(webFile(good, 'web.js'));
  assert.ok(webFile(good, 'web/part.js'));
  for (const bad of ['server.mjs', 'addon.json', 'web/../server.mjs', 'web/link-outside', 'web/link-server', 'web/absent.js', 'web/']) assert.equal(webFile(good, bad), null, bad);
});

test('a server module that never answers is reported instead of holding Claudar', async () => {
  const dir = fresh();
  addon(dir, 'hang', { server: 'export const activate = () => new Promise(() => {});\n' });
  const [entry] = await loadInstalled({ dir, isOn: () => true, contextFor: () => ({}), timeoutMs: 50 });
  assert.match(entry.error, /no answer/);
});

test('a module is stopped when switched off and activated again when switched on', async () => {
  const dir = fresh();
  addon(dir, 'timer', { server: 'export const activate = () => { globalThis.claudarRuns = (globalThis.claudarRuns ?? 0) + 1; return { routes: { "GET /x": async () => ({}) }, stop: () => { globalThis.claudarStops = (globalThis.claudarStops ?? 0) + 1; } }; };\n' });
  const [entry] = await loadInstalled({ dir, isOn: () => true, contextFor: () => ({}) });
  stopAddon(entry);
  stopAddon(entry);
  assert.deepEqual([entry.routes, globalThis.claudarStops], [{}, 1]);
  await startAddon(entry);
  await startAddon(entry);
  assert.deepEqual([Object.keys(entry.routes), globalThis.claudarRuns], [['GET /x'], 2]);
});

test('switched off while it was starting, a module is stopped once it answers', async () => {
  const dir = fresh();
  addon(dir, 'slow', { server: 'export const activate = async () => { await new Promise((r) => setTimeout(r, 20)); return { routes: { "GET /x": async () => ({}) }, stop: () => { globalThis.claudarSlowStopped = true; } }; };\n' });
  const [entry] = await loadInstalled({ dir, isOn: () => false, contextFor: () => ({}) });
  const started = startAddon(entry);
  stopAddon(entry);
  await started;
  assert.deepEqual([entry.routes, globalThis.claudarSlowStopped], [{}, true]);
});

test('a late time limit of a voided run does not mark the addon broken', async () => {
  const dir = fresh();
  addon(dir, 'once', { server: 'let n = 0;\nexport const activate = () => (n++ ? { routes: {} } : new Promise(() => {}));\n' });
  const [entry] = await loadInstalled({ dir, isOn: () => false, contextFor: () => ({}), timeoutMs: 30 });
  const first = startAddon(entry);
  stopAddon(entry);
  await startAddon(entry);
  await first;
  assert.equal(entry.error, null);
});

const skillText = (description) => `---\nname: x\ndescription: ${description}\n---\nBody.\n`;
function giving(root, id, manifest = { rules: ['rules/use.md'], skills: [`skills/${id}-do`] }) {
  const dir = addon(root, id, { manifest });
  mkdirSync(join(dir, 'rules'), { recursive: true });
  writeFileSync(join(dir, 'rules', 'use.md'), `rule of ${id}\n`);
  mkdirSync(join(dir, 'skills', `${id}-do`), { recursive: true });
  writeFileSync(join(dir, 'skills', `${id}-do`, 'SKILL.md'), skillText('does it'));
  return dir;
}

test('an addon gives its rules and skills, read in full', () => {
  const dir = giving(fresh(), 'tool');
  const { manifest, error } = readManifest(dir);
  assert.equal(error, undefined);
  const { rules, skills } = givenBy(dir, manifest);
  assert.deepEqual(rules, [{ path: 'rules/use.md', text: 'rule of tool\n' }]);
  assert.deepEqual(skills.map((s) => [s.name, s.description, s.text]), [['tool-do', 'does it', skillText('does it')]]);
});

test('rules and skills that leave the addon or take another name are refused', () => {
  const root = fresh();
  writeFileSync(join(root, 'secret.md'), 'x');
  const cases = {
    a1: { rules: 'rules/use.md' }, a2: { rules: ['../secret.md'] }, a3: { rules: ['rules/absent.md'] }, a4: { rules: ['rules/out.md'] },
    a5: { skills: ['rules'] }, a6: { skills: ['skills/other'] }, a7: { skills: ['skills/a7-do'] }, claudar: { skills: ['skills/claudar-api'] },
  };
  for (const [id, manifest] of Object.entries(cases)) {
    const dir = giving(root, id, manifest);
    for (const name of ['other', 'claudar-api']) {
      mkdirSync(join(dir, 'skills', name), { recursive: true });
      writeFileSync(join(dir, 'skills', name, 'SKILL.md'), 'x');
    }
    symlinkSync(join(root, 'secret.md'), join(dir, 'rules', 'out.md'));
    if (id === 'a7') symlinkSync(join(root, 'secret.md'), join(dir, 'skills', 'a7-do', 'more.md'));
    assert.match(readManifest(dir).error ?? '', /rules|skill/, id);
  }
});

test('the layer gets the addons that are on', async () => {
  const dir = fresh();
  giving(dir, 'tool');
  giving(dir, 'off');
  addon(dir, 'mute');
  const installed = await loadInstalled({ dir, isOn: () => false, contextFor: () => ({}) });
  const given = layerAddons({ installed, isOn: (id) => id !== 'off' });
  assert.deepEqual(given.map((a) => a.id), ['tool']);
  assert.deepEqual(given[0].rules, ['rule of tool\n']);
});

test('a manifest may name a dictionary file under web/, nothing else', () => {
  const dir = fresh();
  addon(dir, 'ok', { manifest: { i18n: 'web/en.json' } });
  writeFileSync(join(dir, 'ok', 'web', 'en.json'), '{}');
  for (const [id, i18n] of [['outside', '../en.json'], ['notjson', 'web/en.txt'], ['notweb', 'en.json'], ['number', 3]]) addon(dir, id, { manifest: { i18n } });
  assert.equal(readManifest(join(dir, 'ok')).error, undefined);
  for (const id of ['outside', 'notjson', 'notweb', 'number']) assert.match(readManifest(join(dir, id)).error, /i18n/, id);
});

test('an addon declaring settings is read, and a bad declaration leaves it off', () => {
  const root = fresh();
  const good = addon(root, 'ok-settings', { manifest: { settings: [{ key: 'url', label: 'Address', type: 'url' }] } });
  assert.equal(readManifest(good).error, undefined);
  const bad = addon(root, 'bad-settings', { manifest: { settings: [{ key: 'url', label: 'Address', type: 'colour' }] } });
  assert.match(readManifest(bad).error ?? '', /type/);
});

function withBin(root, id, bin, files = {}) {
  const dir = addon(root, id, { manifest: { bin } });
  for (const [path, text] of Object.entries(files)) { mkdirSync(join(dir, path, '..'), { recursive: true }); writeFileSync(join(dir, path), text, { mode: 0o755 }); }
  return dir;
}

test('an addon gives its CLIs, read in full, each named by its file', () => {
  const dir = withBin(fresh(), 'tool', ['bin/tool-run', 'bin/other'], { 'bin/tool-run': '#!/bin/sh\necho run\n', 'bin/other': '#!/bin/sh\necho other\n' });
  const { manifest, error } = readManifest(dir);
  assert.equal(error, undefined);
  const { bin } = givenBy(dir, manifest);
  assert.deepEqual(bin.map((b) => [b.name, b.text]), [['tool-run', '#!/bin/sh\necho run\n'], ['other', '#!/bin/sh\necho other\n']]);
});

test('CLIs that leave the addon, repeat a name or take one of Claudar\'s are refused', () => {
  const root = fresh();
  const cases = {
    missing: [['bin/absent'], {}],
    outside: [['../x'], {}],
    notList: ['bin/x', {}],
    twice: [['bin/a/same', 'bin/b/same'], { 'bin/a/same': 'x', 'bin/b/same': 'y' }],
    claudars: [['bin/claudar-backlog'], { 'bin/claudar-backlog': 'x' }],
    playwright: [['bin/playwright-cli'], { 'bin/playwright-cli': 'x' }],
    shape: [['bin/Bad Name'], { 'bin/Bad Name': 'x' }],
  };
  for (const [id, [bin, files]] of Object.entries(cases)) {
    const dir = withBin(root, `bad-${id.toLowerCase()}`, bin, files);
    assert.match(readManifest(dir).error ?? '', /bin|CLI/, id);
  }
  const link = withBin(root, 'linked', ['bin/linked-x'], { 'bin/real': 'x' });
  symlinkSync(join(link, 'bin', 'real'), join(link, 'bin', 'linked-x'));
  assert.match(readManifest(link).error ?? '', /bin|CLI/, 'a symlink');
});

test('the layer receives the CLIs of an addon that is on, with their real path', () => {
  const root = fresh();
  const dir = withBin(root, 'tool', ['bin/tool-run'], { 'bin/tool-run': '#!/bin/sh\n' });
  const installed = [{ id: 'tool', dir, manifest: readManifest(dir).manifest }];
  const [on] = layerAddons({ installed, isOn: (id) => id === 'tool' });
  assert.deepEqual(on.bin.map((b) => b.name), ['tool-run']);
  assert.ok(statSync(on.bin[0].file).isFile());
  assert.equal(layerAddons({ installed, isOn: () => false }).find((a) => a.id === 'tool'), undefined);
});
