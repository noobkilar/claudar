import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_THEMES } from '../web/theme.js';

const node = (tag) => ({
  tag, attrs: {}, listeners: {}, children: [], textContent: '',
  setAttribute(k, v) { this.attrs[k] = v; },
  addEventListener(k, f) { this.listeners[k] = f; },
  append(...c) { this.children.push(...c); },
  replaceChildren(...c) { this.children = c; },
  focus() {}, remove() {}, select() {},
  showModal() { this.returnValue = 'ok'; this.listeners.close?.(); },
});
const find = (root, match) => (match(root) ? root : (root.children ?? []).map((c) => find(c, match)).find(Boolean));
const button = (root, text) => find(Array.isArray(root) ? { children: root } : root, (n) => n.tag === 'button' && n.children?.[0] === text);
const click = (root, text) => button(root, text).listeners.click();

globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.window = {};
globalThis.fetch = async () => ({ ok: true, status: 204 });
globalThis.document = { createElement: node, createTextNode: String, getElementById: () => node('style'), head: node('head'), body: node('body'), documentElement: { dataset: {} } };
globalThis.Node = Object;

const { messageThemeMenu, messageThemeEditor } = await import('../web/message-theme-settings.js');
const { themePanel } = await import('../web/theme-settings.js');
const { S } = await import('../web/api.js');
const mine = (id = 'messages-1') => ({ id, name: 'Mine', code: 'night', light: {}, dark: {} });

test('creating copies the current message theme', () => {
  S.theme = { messageTheme: 'nord', messageCustom: [] };
  click(messageThemeMenu(() => {}, () => {}), 'Créer le mien');
  const [created] = S.theme.messageCustom;
  assert.equal(S.theme.messageTheme, created.id);
  assert.deepEqual(created.dark, MESSAGE_THEMES.find((t) => t.id === 'nord').dark);
});

test('deleting the selected theme goes back to claudar', async () => {
  S.theme = { messageTheme: 'messages-1', messageCustom: [mine()] };
  click(messageThemeEditor(() => {}), 'Supprimer le thème');
  await new Promise((resolve) => setTimeout(resolve));
  assert.deepEqual([S.theme.messageTheme, S.theme.messageCustom], ['claudar', []]);
});

test('a built-in theme has no editor', () => {
  S.theme = { messageTheme: 'nord', messageCustom: [] };
  assert.equal(messageThemeEditor(() => {}), '');
});

test('editing a colour changes the shown variant of the custom theme only', () => {
  S.theme = { messageTheme: 'messages-1', messageCustom: [mine()] };
  const input = find(messageThemeEditor(() => {}), (n) => n.attrs?.['aria-label'] === 'Réflexion Sombre');
  input.listeners.change({ target: { value: '#123456' } });
  assert.deepEqual([S.theme.messageCustom[0].dark, S.theme.messageCustom[0].light], [{ thinking: '#123456' }, {}]);
});

test('no twenty-first theme', () => {
  S.theme = { messageTheme: 'claudar', messageCustom: Array.from({ length: 20 }, (_, i) => mine(`messages-${i}`)) };
  const create = button(messageThemeMenu(() => {}, () => {}), 'Créer le mien');
  assert.ok(create.disabled || create.attrs.disabled !== undefined);
});

test('each page links to the other', () => {
  const opened = [];
  S.theme = { messageTheme: 'claudar', messageCustom: [] };
  click(themePanel((key) => opened.push(key)), 'Couleurs des messages →');
  click(messageThemeMenu(() => {}, (key) => opened.push(key)), 'Thème de Claudar →');
  assert.deepEqual(opened, ['messages', 'theme']);
});
