import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowOf, segmentsOf } from '../web/listwindow.js';

const rows = (px) => () => px;
const at = (top, more = {}) => windowOf({ count: 3000, size: 50, heightOf: rows(20), top, bottom: top + 400, ...more });

test('the window holds `size` items, centred on what is on screen', () => {
  assert.deepEqual(at(0), { start: 0, end: 50 });
  const middle = at(1000 * 20);
  assert.equal(middle.end - middle.start, 50);
  assert.equal(1000 - middle.start, middle.end - 1020);
});

test('the window stops at both ends of the list', () => {
  assert.deepEqual(at(3000 * 20 - 400), { start: 2950, end: 3000 });
  assert.deepEqual(at(10_000_000), { start: 2950, end: 3000 });
  assert.deepEqual(at(-5000), { start: 0, end: 50 });
  assert.deepEqual(windowOf({ count: 12, size: 50, heightOf: rows(20), top: 0, bottom: 100 }), { start: 0, end: 12 });
});

test('a small scroll keeps the window, a larger one moves it', () => {
  const first = at(1000 * 20);
  assert.deepEqual(at(1003 * 20, { start: first.start }), first);
  assert.notDeepEqual(at(1012 * 20, { start: first.start }), first);
});

test('a screen taller than the window draws all it shows', () => {
  const { start, end } = windowOf({ count: 3000, size: 50, heightOf: rows(10), top: 5000, bottom: 6000 });
  assert.ok(start <= 500 && end >= 601);
});

test('variable heights are followed', () => {
  const heightOf = (i) => (i < 100 ? 200 : 20);
  const { start, end } = windowOf({ count: 1000, size: 50, heightOf, top: 100 * 200, bottom: 100 * 200 + 400 });
  assert.ok(start <= 100 && end >= 121);
});

test('the spacers hold the height of everything that is not drawn', () => {
  assert.deepEqual(segmentsOf({ count: 100, start: 40, end: 43, pinned: [2, 41, 90, -1], heightOf: rows(10) }), [
    { gap: 20 }, { index: 2 }, { gap: 370 }, { index: 40 }, { index: 41 }, { index: 42 }, { gap: 470 }, { index: 90 }, { gap: 90 },
  ]);
  assert.deepEqual(segmentsOf({ count: 3, start: 0, end: 3, pinned: [], heightOf: rows(10) }), [{ gap: 0 }, { index: 0 }, { index: 1 }, { index: 2 }, { gap: 0 }]);
});
