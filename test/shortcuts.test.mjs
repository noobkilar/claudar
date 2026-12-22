import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { shortcuts, saveShortcut, actionOfCombo, comboOf, isUsableCombo } = await import('../web/shortcuts.js');

test('every action has its default combination until Dev changes one, and the old dictation hotkey carries over', () => {
  assert.deepEqual(shortcuts(), { dictate: 'Alt+M', screenshot: 'Alt+Shift+S', region: 'Shift+Meta+S', photo: 'Alt+Shift+P', files: 'Alt+Shift+F', terminal: 'Alt+Shift+T', plus: 'Alt+Shift+A' });
  saveShortcut('photo', 'Ctrl+Alt+P');
  assert.equal(shortcuts().photo, 'Ctrl+Alt+P');
  assert.equal(actionOfCombo('Ctrl+Alt+P'), 'photo');
  saveShortcut('files', '');
  assert.equal(actionOfCombo(''), null, 'a removed shortcut matches nothing');
});

test('a combination is read from the physical key, and a bare letter is refused', () => {
  assert.equal(comboOf({ code: 'KeyS', key: 'Í', altKey: true, shiftKey: true }), 'Alt+Shift+S');
  assert.equal(comboOf({ code: 'ShiftLeft', key: 'Shift', shiftKey: true }), null);
  assert.equal(isUsableCombo('S'), false);
  assert.equal(isUsableCombo('F9'), true);
});
