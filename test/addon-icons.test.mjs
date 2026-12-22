import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');

test('every addon has a drawn icon in the dock, never the fallback dot', () => {
  const keys = [...read('addons.js').matchAll(/^\s*\{ key: '([a-z-]+)', scope: '[a-z]+', label:/gm)].map((m) => m[1]);
  const block = read('dock.js').match(/const ICON_PATHS = \{([\s\S]*?)\n\};/)[1];
  const drawn = new Set([...block.matchAll(/^\s*([a-z-]+):/gm)].map((m) => m[1]));
  assert.ok(keys.length >= 3, `found ${keys.length} addons`);
  assert.deepEqual(keys.filter((k) => !drawn.has(k)), []);
});

test('every addon says whether it is about the session or global', () => {
  const rows = [...read('addons.js').matchAll(/^\s*\{ key: '([a-z-]+)',(.*)$/gm)];
  assert.deepEqual(rows.filter(([, , rest]) => !/^ scope: '(session|global)',/.test(rest)).map(([, k]) => k), []);
});
