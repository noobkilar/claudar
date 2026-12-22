import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readSources } from '../src/sources.mjs';

function dirWith(files) {
  const dir = mkdtempSync(join(tmpdir(), 'dj-sources-'));
  for (const [name, body, mode] of files) {
    writeFileSync(join(dir, name), body);
    chmodSync(join(dir, name), mode);
  }
  return dir;
}

test('every executable in the directory is asked for the day, and its events come back named after it', () => {
  const dir = dirWith([
    ['reunion', '#!/bin/sh\n[ "$1" = 2026-10-22 ] || exit 3\necho \'{"at":"2026-10-22T16:00:00Z","end":"2026-10-22T17:00:00Z","title":"DSM","detail":"Grace, Linus"}\'\necho "not json"\n', 0o755],
    ['notes.txt', 'ignored', 0o644],
  ]);
  const { events, errors } = readSources(dir, '2026-10-22');
  assert.deepEqual(events, [{ source: 'reunion', at: '2026-10-22T16:00:00Z', end: '2026-10-22T17:00:00Z', title: 'DSM', detail: 'Grace, Linus', ticket: null }]);
  assert.deepEqual(errors, []);
});

test('a source that fails is reported and does not stop the others', () => {
  const dir = dirWith([
    ['broken', '#!/bin/sh\necho boom >&2\nexit 1\n', 0o755],
    ['ok', '#!/bin/sh\necho \'{"at":"2026-10-22T16:00:00Z","end":"2026-10-22T16:30:00Z","title":"x"}\'\n', 0o755],
  ]);
  const { events, errors } = readSources(dir, '2026-10-22');
  assert.equal(events.length, 1);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].source, 'broken');
  assert.match(errors[0].message, /boom/);
});

test('an event with no valid start or end is dropped', () => {
  const dir = dirWith([['s', '#!/bin/sh\necho \'{"at":"nope","end":"2026-10-22T16:30:00Z","title":"x"}\'\necho \'{"at":"2026-10-22T17:00:00Z","end":"2026-10-22T16:00:00Z","title":"y"}\'\n', 0o755]]);
  assert.deepEqual(readSources(dir, '2026-10-22').events, []);
});

test('no directory means no source', () => {
  assert.deepEqual(readSources(join(tmpdir(), 'dj-none-here'), '2026-10-22'), { events: [], errors: [] });
});
