import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialSwitches, createCatalog } from '../server/addons.mjs';

test('a new install starts with its optional addons on, an existing one with all', () => {
  const on = (s) => Object.keys(s).filter((k) => s[k]).sort();
  assert.deepEqual(on(initialSwitches({ isExisting: false })), ['journal']);
  assert.equal(on(initialSwitches({ isExisting: true })).length, 1);
});

test('a switch saved for an addon no longer shipped loads, and leaves its id to an installed one', async () => {
  const { loadState } = await import('../server/state.mjs');
  const { isTakenId } = await import('../server/installed.mjs');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'addon-gone-'));
  const gone = ['review', 'reviews', 'notifications'];
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ addonSwitches: { review: true, reviews: false, notifications: true } }));
  const installed = [];
  const c = createCatalog({ state: loadState(dir), save() {}, installed: () => installed });
  for (const id of gone) {
    assert.equal(isTakenId(id), false, id);
    assert.equal(c.list().addons.some((a) => a.id === id), false, id);
    assert.equal(c.switch(id, true), 'unknown', id);
    installed.push({ id, error: null, manifest: { name: id, web: 'web.js', needs: [] } });
    assert.equal(c.list().addons.find((a) => a.id === id).origin, 'installed', id);
  }
  assert.deepEqual(gone.map((id) => c.isOn(id)), [true, false, true]);
});

test('a built-in cannot be switched off', () => {
  const c = createCatalog({ state: { addonSwitches: {} }, save() {} });
  assert.equal(c.switch('tests', false), 'builtin');
  assert.equal(c.switch('nope', false), 'unknown');
  assert.equal(c.isOn('tests'), true);
});

test('a switch is kept, told to the listener and listed', () => {
  const state = { addonSwitches: { journal: true } };
  const seen = [];
  const c = createCatalog({ state, save: () => seen.push('saved'), onChange: (id, isOn) => seen.push(`${id}:${isOn}`) });
  assert.equal(c.switch('journal', false), 'ok');
  assert.deepEqual(seen, ['saved', 'journal:false']);
  assert.equal(state.addonSwitches.journal, false);
  const journalCard = c.list().addons.find((a) => a.id === 'journal');
  assert.deepEqual(journalCard, { id: 'journal', origin: 'optional', isOn: false, name: null, description: null, version: null, scope: null, icon: null, source: null, needs: [], gives: { rules: [], skills: [], bin: [] }, hasSettings: false, webPath: null, i18nPath: null, error: null });
  assert.equal(c.list().addons.find((a) => a.id === 'tests').origin, 'builtin');
});

test('an installed addon is listed and on until switched off', () => {
  const installed = [{ id: 'hello', error: null, source: 'somewhere', manifest: { name: 'Hello', description: 'd', version: '1.0.0', scope: 'session', icon: 'M0 0', web: 'web.js', needs: [] } }];
  const c = createCatalog({ state: { addonSwitches: {} }, save() {}, installed: () => installed });
  assert.equal(c.isOn('hello'), true);
  assert.equal(c.list().addons.find((a) => a.id === 'hello').webPath, '/x/hello/web.js');
  assert.equal(c.switch('hello', false), 'ok');
  assert.equal(c.isOn('hello'), false);
});

test('an addon added since the server started can be switched, a prototype name cannot pass for one', () => {
  const state = { addonSwitches: { late: false } };
  const c = createCatalog({ state, save() {}, exists: (id) => id === 'late' });
  assert.equal(c.switch('late', true), 'ok');
  assert.equal(state.addonSwitches.late, true);
  assert.equal(c.isOn('constructor'), false);
});

test('the journal is an addon that stays on for a state saved before it existed', async () => {
  const { loadState } = await import('../server/state.mjs');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'addon-journal-'));
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ addonSwitches: { journal: true } }));
  const { addonSwitches } = loadState(dir);
  assert.equal(addonSwitches.journal, true);
});

test('a card says when its addon rules do not fit', () => {
  const c = createCatalog({ state: { addonSwitches: { journal: true } }, save() {}, leftOut: () => ['journal'] });
  const of = (id) => c.list().addons.find((a) => a.id === id);
  assert.equal(of('journal').isOverRuleBudget, true);
  assert.equal('isOverRuleBudget' in of('subagents'), false);
});

test('an installed addon lists what it gives and whether it has settings, from its manifest alone', () => {
  const manifest = { name: 'Tool', web: 'web.js', needs: [], rules: ['rules/use.md'], skills: ['skills/tool-do'], bin: ['bin/tool-run'], settings: [{ key: 'url', label: 'A', type: 'url' }] };
  const c = createCatalog({ state: { addonSwitches: {} }, save() {}, installed: () => [{ id: 'tool', error: null, manifest }, { id: 'plain', error: null, manifest: { name: 'Plain', web: 'web.js', needs: [] } }] });
  const tool = c.list().addons.find((a) => a.id === 'tool');
  assert.deepEqual(tool.gives, { rules: ['rules/use.md'], skills: ['tool-do'], bin: ['tool-run'] });
  assert.equal(tool.hasSettings, true);
  const plain = c.list().addons.find((a) => a.id === 'plain');
  assert.deepEqual(plain.gives, { rules: [], skills: [], bin: [] });
  assert.equal(plain.hasSettings, false);
});
