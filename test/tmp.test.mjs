import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const dir = new URL('.', import.meta.url);

test('a test file’s temporary folders go away with it', () => {
  const code = `await import(${JSON.stringify(new URL('tmp.mjs', dir).href)}); const { tmpdir } = await import('node:os'); process.stdout.write(tmpdir());`;
  const made = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' }).stdout;
  assert.notEqual(made, tmpdir());
  assert.throws(() => readdirSync(made), { code: 'ENOENT' });
});

test('every test file that makes temporary folders imports tmp.mjs first', () => {
  const bad = ['./', '../plugins/claudar-journal/test/', '../runner/tests/'].flatMap((folder) => readdirSync(new URL(folder, dir))
    .filter((f) => f.endsWith('.mjs') && f !== 'tmp.mjs')
    .filter((f) => {
      const source = readFileSync(new URL(folder + f, dir), 'utf8');
      return /mkdtemp|tmpdir\(/.test(source) && source.match(/^import .*$/m)?.[0] !== "import './tmp.mjs';";
    })
    .map((f) => folder + f));
  assert.deepEqual(bad, []);
});
