import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jsonTreeModel } from '../web/jsontree.js';

test('jsonTreeModel opens two levels and previews arrays as [n]', () => {
  const root = jsonTreeModel({ data: [{ id: 1, tags: ['a', 'b'] }], meta: { total: 1 }, ok: true, note: null });
  assert.equal(root.kind, 'object');
  assert.equal(root.preview, '{4}');
  assert.equal(root.isOpen, true);
  const data = root.children.find((c) => c.key === 'data');
  assert.equal(data.kind, 'array');
  assert.equal(data.preview, '[1]');
  assert.equal(data.isOpen, true);
  assert.equal(data.path, '$.data');
  const first = data.children[0];
  assert.equal(first.path, '$.data[0]');
  assert.equal(first.isOpen, false);
  assert.equal(first.children.find((c) => c.key === 'tags').preview, '[2]');
  assert.deepEqual(root.children.map((c) => [c.key, c.kind, c.preview]).slice(2), [['ok', 'boolean', 'true'], ['note', 'null', 'null']]);
  assert.equal(jsonTreeModel('x'.repeat(300)).preview.length <= 122, true);
});
