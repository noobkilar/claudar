import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keptField, dropTyped, replaceKeepingFocus } from '../web/keeptyped.js';

globalThis.document = { activeElement: null };

function field() {
  const listeners = [];
  return {
    value: '', dataset: {}, selectionStart: 0, selectionEnd: 0,
    addEventListener: (_, fn) => listeners.push(fn),
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
    focus() { document.activeElement = this; },
    type(text) { this.value = text; this.selectionStart = this.selectionEnd = text.length; listeners.forEach((fn) => fn()); },
  };
}

function menu() {
  const nodes = [];
  const drop = (n) => { if (n === document.activeElement) document.activeElement = null; };
  return {
    childNodes: nodes,
    contains: (n) => nodes.includes(n),
    querySelectorAll: () => nodes,
    append(n) { nodes.push(n); },
    replaceChild(next, old) { drop(old); nodes[nodes.indexOf(old)] = next; },
  };
}

test('a redraw keeps the typed text, the focus and the caret', () => {
  const root = menu();
  const before = keptField('name', field());
  replaceKeepingFocus(root, [before]);
  before.focus();
  before.type('Release');
  before.setSelectionRange(2, 2);

  const after = keptField('name', field());
  replaceKeepingFocus(root, [after]);

  assert.equal(after.value, 'Release');
  assert.equal(document.activeElement, after);
  assert.deepEqual([after.selectionStart, after.selectionEnd], [2, 2]);
});

test('an untouched field follows what the server says, a sent one starts over', () => {
  assert.equal(keptField('p1', field(), 'first').value, 'first');
  assert.equal(keptField('p1', field(), 'second').value, 'second');
  const typed = keptField('p1', field(), 'second');
  typed.type('mine');
  assert.equal(keptField('p1', field(), 'third').value, 'mine');
  dropTyped('p1');
  assert.equal(keptField('p1', field(), 'third').value, 'third');
});
