import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patchChildren } from '../web/keeptyped.js';

const node = (text) => ({ text, isEqualNode: (other) => other.text === text });
function rootOf(...children) {
  const root = {
    childNodes: [...children],
    replaceChild(next, old) { this.childNodes[this.childNodes.indexOf(old)] = next; },
    append(n) { this.childNodes.push(n); },
  };
  for (const c of children) c.remove = () => root.childNodes.splice(root.childNodes.indexOf(c), 1);
  return root;
}

test('a child that draws the same is kept, only what changed is replaced', () => {
  const [a, b, c] = [node('a'), node('b'), node('c')];
  const root = rootOf(a, b, c);
  const changed = node('B');
  patchChildren(root, [node('a'), changed, node('c')]);
  assert.deepEqual(root.childNodes, [a, changed, c]);
  assert.equal(root.childNodes[0], a);
});

test('extra children go and new ones are appended', () => {
  const [a, b] = [node('a'), node('b')];
  const root = rootOf(a, b);
  patchChildren(root, [node('a')]);
  assert.deepEqual(root.childNodes, [a]);
  const d = node('d');
  patchChildren(root, [node('a'), d]);
  assert.deepEqual(root.childNodes, [a, d]);
});

test('empty strings are not children', () => {
  const root = rootOf();
  const a = node('a');
  patchChildren(root, ['', a, null]);
  assert.deepEqual(root.childNodes, [a]);
});

test('a child whose field holds something else is replaced', () => {
  const field = (value) => ({ isEqualNode: () => true, querySelectorAll: () => [{ value }] });
  const old = field('sent');
  const root = rootOf(old);
  const empty = field('');
  patchChildren(root, [empty]);
  assert.deepEqual(root.childNodes, [empty]);
});
