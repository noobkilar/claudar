import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readLocal } from '../server/localfile.mjs';

const root = mkdtempSync(join(tmpdir(), 'claudar-local-'));
writeFileSync(join(root, 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
writeFileSync(join(root, 'notes.md'), '# Titre\n');
writeFileSync(join(root, 'app.env'), 'TOKEN=x');
mkdirSync(join(root, '.ssh')); writeFileSync(join(root, '.ssh', 'id_ed25519'), 'k');
symlinkSync('/etc/hostname', join(root, 'out.txt'));

test('an image under an allowed root is served raw with its type', () => {
  const r = readLocal(join(root, 'shot.png'), { roots: [root] });
  assert.equal(r.type, 'image/png');
  assert.equal(r.buffer.length, 4);
});

test('a text file comes back as text', () => {
  assert.deepEqual(readLocal(join(root, 'notes.md'), { roots: [root] }), { text: '# Titre\n', name: 'notes.md' });
});

test('secrets, a path outside the roots and a symlink leaving them are refused', () => {
  assert.equal(readLocal(join(root, 'app.env'), { roots: [root] }).refused, 'secret');
  assert.equal(readLocal(join(root, '.ssh', 'id_ed25519'), { roots: [root] }).refused, 'secret');
  assert.equal(readLocal('/etc/hostname', { roots: [root] }).refused, 'outside');
  assert.equal(readLocal(join(root, 'out.txt'), { roots: [root] }).refused, 'outside');
  assert.equal(readLocal(join(root, 'nope.txt'), { roots: [root] }).refused, 'missing');
});
