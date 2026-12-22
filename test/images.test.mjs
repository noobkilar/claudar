import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createImageStore } from '../server/images.mjs';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

test('an image is stored once under its content hash, private to the user', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'img-')), 'images');
  const store = createImageStore(dir);
  const a = store.save(PNG, 'image/png');
  const b = store.save(PNG, 'image/png');
  assert.match(a.name, /^[0-9a-f]{16}\.png$/);
  assert.equal(a.name, b.name);
  assert.equal(a.path, join(dir, a.name));
  assert.equal(statSync(a.path).mode & 0o777, 0o600);
  assert.deepEqual(store.read(a.name), { buffer: PNG, type: 'image/png' });
});

test('only images, only stored names', () => {
  const store = createImageStore(join(mkdtempSync(join(tmpdir(), 'img-')), 'images'));
  assert.throws(() => store.save(PNG, 'text/html'), /image type/);
  assert.equal(store.read('../state.json'), null);
  assert.equal(store.read('0123456789abcdef.png'), null);
});

import { createFileStore } from '../server/images.mjs';

test('a file is stored under its content hash with its own name, made safe', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'files-')), 'files');
  const store = createFileStore(dir);
  const a = store.save(Buffer.from('hello'), '../../etc/pass wd.txt');
  assert.match(a.path, /\/files\/[0-9a-f]{16}\/pass wd\.txt$/);
  assert.equal(a.name, 'pass wd.txt');
  assert.equal(statSync(a.path).mode & 0o777, 0o600);
  assert.equal(store.save(Buffer.from('x'), '').name, 'fichier');
});
