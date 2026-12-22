import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runtimeRoot } from '../server/runtimeroot.mjs';

const uid = process.getuid();
const scratch = (t) => {
  const base = mkdtempSync(join(tmpdir(), 'runtimeroot-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return base;
};

test('XDG_RUNTIME_DIR wins untouched', () => {
  assert.equal(runtimeRoot({ XDG_RUNTIME_DIR: '/run/user/1' }, uid, '/nowhere'), '/run/user/1');
});

test('without it, a per-user directory is created with mode 0700', (t) => {
  const base = scratch(t);
  const dir = runtimeRoot({}, uid, base);
  assert.equal(dir, join(base, `claudar-runtime-${uid}`));
  assert.equal(statSync(dir).mode & 0o777, 0o700);
});

test('a directory open to group or others is refused', (t) => {
  const base = scratch(t);
  mkdirSync(join(base, `claudar-runtime-${uid}`));
  chmodSync(join(base, `claudar-runtime-${uid}`), 0o755);
  assert.throws(() => runtimeRoot({}, uid, base), /not a private directory/);
});

test('a symlink planted at the path is refused', (t) => {
  const base = scratch(t);
  mkdirSync(join(base, 'elsewhere'), { mode: 0o700 });
  symlinkSync(join(base, 'elsewhere'), join(base, `claudar-runtime-${uid}`));
  assert.throws(() => runtimeRoot({}, uid, base), /not a private directory/);
});

test('a directory owned by someone else is refused', (t) => {
  const base = scratch(t);
  assert.throws(() => runtimeRoot({}, uid + 1, base), /not a private directory/);
});
