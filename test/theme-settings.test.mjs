import { test } from 'node:test';
import assert from 'node:assert/strict';

const node = (tag) => ({
  tag, attrs: {}, listeners: {}, children: [], textContent: '',
  setAttribute(k, v) { this.attrs[k] = v; },
  addEventListener(k, f) { this.listeners[k] = f; },
  append(...c) { this.children.push(...c); },
  replaceChildren(...c) { this.children = c; },
});
const find = (root, match) => (match(root) ? root : (root.children ?? []).map((c) => find(c, match)).find(Boolean));

globalThis.Node = class {};
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.window = {};
globalThis.fetch = async () => ({ ok: true, status: 204 });
globalThis.document = { createElement: node, createTextNode: String, getElementById: () => node('style'), head: node('head'), documentElement: { dataset: {} } };
globalThis.Node = Object;

test('an edited colour survives choosing another theme', async () => {
  const { themePanel } = await import('../web/theme-settings.js');
  const { S } = await import('../web/api.js');
  const seeds = { accent: '#111111', background: '#ffffff', text: '#000000', success: '#008800', error: '#880000' };
  S.theme = { selected: 'custom-1', code: 'night', messages: {}, custom: [{ id: 'custom-1', name: 'Mine', light: seeds, dark: seeds }] };
  const panel = themePanel();
  const accent = find(panel, (n) => n.attrs?.['aria-label'] === 'Accent Clair');
  accent.listeners.input({ target: { value: '#ff0000' } });
  accent.listeners.change({ target: { value: '#ff0000' } });
  find(panel, (n) => n.tag === 'button' && n.children?.[0] === 'Nord').listeners.click();
  assert.equal(S.theme.selected, 'nord');
  assert.equal(S.theme.custom[0].light.accent, '#ff0000');
});

test('the theme section shows the components and switches the real variant', async () => {
  const { themePanel } = await import('../web/theme-settings.js');
  const { S } = await import('../web/api.js');
  const picked = [];
  S.chrome = { setVariant: (v) => picked.push(v) };
  S.theme = { selected: 'claudar', code: 'night', custom: [], messages: {} };
  const panel = themePanel();
  assert.ok(find(panel, (n) => n.className === 'ui-gallery'));
  find(panel, (n) => n.tag === 'button' && n.children?.[0] === 'Clair').listeners.click();
  assert.deepEqual(picked, ['light']);
});
