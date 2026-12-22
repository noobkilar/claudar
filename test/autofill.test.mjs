import { test } from 'node:test';
import assert from 'node:assert/strict';

const made = [];
globalThis.document = { createElement: (tag) => { const node = { tag, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, append() {}, addEventListener() {} }; made.push(node); return node; } };
globalThis.location = { search: '', origin: 'http://x', href: 'http://x/' };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
globalThis.Node = class {};

test('free-text fields opt out of the browser autofill, the other inputs are left alone', async () => {
  const { el } = await import('../web/api.js');
  for (const [tag, attrs] of [['input', {}], ['input', { type: 'text' }], ['input', { type: 'search' }], ['textarea', {}]]) {
    const node = el(tag, attrs);
    assert.equal(node.attrs.autocomplete, 'nope', `${tag} ${attrs.type}`);
    assert.ok('data-1p-ignore' in node.attrs);
    assert.match(node.attrs.name, /^cl-[a-z0-9]+$/, 'a name of its own');
  }
  assert.equal(el('input', { type: 'checkbox' }).attrs.autocomplete, undefined);
  assert.equal(el('input', { type: 'password', autocomplete: 'current-password' }).attrs.autocomplete, 'current-password');
  assert.equal(el('div').attrs.autocomplete, undefined);
  assert.equal(el('input', { name: 'pattern' }).attrs.name, 'pattern', 'a name given stays');
});
