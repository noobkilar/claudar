import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLineCache } from '../server/linecache.mjs';

const fileWith = (text) => { const path = join(mkdtempSync(join(tmpdir(), 'lc-')), 't.jsonl'); writeFileSync(path, text); return path; };

test('a line cache keeps what its picker returns and reads only what was appended', () => {
  let read = 0;
  const linesOf = createLineCache((line) => { read += 1; return line.n % 2 ? line.n : undefined; });
  const path = fileWith('{"n":1}\n{"n":2}\n');
  assert.deepEqual(linesOf(path), [1]);
  appendFileSync(path, '{"n":3}\n');
  assert.deepEqual(linesOf(path), [1, 3]);
  assert.equal(read, 3);
});

test('a line cache starts over when the file got shorter, and answers nothing for a missing file', () => {
  const linesOf = createLineCache((line) => line.n);
  const path = fileWith('{"n":1}\n{"n":2}\n');
  linesOf(path);
  writeFileSync(path, '{"n":9}\n');
  assert.deepEqual(linesOf(path), [9]);
  assert.deepEqual(linesOf(`${path}.missing`), []);
});
