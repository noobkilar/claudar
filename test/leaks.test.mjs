import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findLeaks, personalWords } from './leaks.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = name => fileURLToPath(new URL(`./fixtures/leaks/${name}`, import.meta.url));

test('a slashed line is a pattern, the others are words', () => {
  const hits = findLeaks([fixture('leaky.md')], ['Initech', '/\\bINI-\\d+/', '/@initech\\b/', 'Ledger']);
  assert.deepEqual(hits.map(h => h.word).sort(), ['@initech', 'INI-1234', 'Initech', 'Ledger', 'initech']);
  assert.deepEqual([...new Set(hits.map(h => h.line))].sort(), [1, 2, 3, 4]);
});

test('words match whole words only, and come from outside the repo', () => {
  assert.deepEqual(findLeaks([fixture('names.md')], ['Ada']).map(h => h.line), [1, 2]);
  assert.deepEqual(findLeaks([fixture('names.md')], []).length, 0);
});

test('nothing tracked holds a name the profile lists', () => {
  const isDetector = (f) => f === 'test/leaks.mjs' || f === 'test/leaks.test.mjs' || f.startsWith('test/fixtures/leaks/');
  const isBinary = (f) => /\.(png|jpe?g|gif|ico|ttf|woff2?|zip|gz)$/i.test(f);
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0')
    .filter((f) => f && !isDetector(f) && !isBinary(f) && existsSync(`${root}${f}`)).map((f) => `${root}${f}`);
  assert.deepEqual(findLeaks(files, personalWords()), []);
});
