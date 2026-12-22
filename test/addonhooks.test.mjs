import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callHooks, startAddon, stopAddon } from '../server/installed.mjs';

const entry = (id, hooks, run = Symbol(id)) => ({ id, run, hooks });

test('callHooks answers in addon order and skips addons that are off or lack the hook', async () => {
  const seen = [];
  const entries = [
    entry('a', { rows: (x) => { seen.push(['a', x]); return 1; } }),
    entry('b', { other: () => 2 }),
    entry('c', { rows: () => 3 }, null),
    entry('d', { rows: async () => 4 }),
  ];
  assert.deepEqual(await callHooks(entries, 'rows', 'payload'), [1, 4]);
  assert.deepEqual(seen, [['a', 'payload']]);
});

test('a hook that throws is logged and the others still answer', async () => {
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    const entries = [entry('bad', { closeCheck: () => { throw new Error('boom'); } }), entry('good', { closeCheck: () => ['one'] })];
    assert.deepEqual(await callHooks(entries, 'closeCheck', {}), [['one']]);
  } finally { console.error = original; }
  assert.match(errors[0], /addon bad hook closeCheck/);
});

test('stopping an addon forgets its hooks', () => {
  const e = { id: 'x', run: Symbol('x'), hooks: { rows() {} }, routes: {}, stop: null };
  stopAddon(e);
  assert.deepEqual(e.hooks, {});
  assert.equal(typeof startAddon, 'function');
});
