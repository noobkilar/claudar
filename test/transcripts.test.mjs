import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Tail, transcriptPath, subagentsOf } from '../server/transcripts.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'claudar-'));

test('reads only what was appended', () => {
  const file = join(tmp(), 's.jsonl');
  writeFileSync(file, '{"a":1}\n');
  const tail = new Tail(file);
  assert.deepEqual(tail.read(), [{ a: 1 }]);
  appendFileSync(file, '{"a":2}\nnot json\n');
  assert.deepEqual(tail.read(), [{ a: 2 }]);
  assert.deepEqual(tail.read(), []);
});

test('a line written in two halves comes out once, whole', () => {
  const file = join(tmp(), 's.jsonl');
  writeFileSync(file, '{"text":"l\'é');
  const tail = new Tail(file);
  assert.deepEqual(tail.read(), []);
  appendFileSync(file, 'té"}\n');
  assert.deepEqual(tail.read(), [{ text: "l'été" }]);
});

test('a missing file reads as empty, then picks up once created', () => {
  const file = join(tmp(), 's.jsonl');
  const tail = new Tail(file);
  assert.deepEqual(tail.read(), []);
  writeFileSync(file, '{"a":1}\n');
  assert.deepEqual(tail.read(), [{ a: 1 }]);
});

test('transcriptPath finds the session in any project directory', () => {
  const root = tmp();
  mkdirSync(join(root, '-proj'));
  writeFileSync(join(root, '-proj', 'abc.jsonl'), '');
  assert.equal(transcriptPath('abc', { root }), join(root, '-proj', 'abc.jsonl'));
  assert.equal(transcriptPath('nope', { root }), null);
});

test('subagentsOf pairs each transcript with its meta', () => {
  const root = tmp();
  const file = join(root, 'abc.jsonl');
  writeFileSync(file, '');
  mkdirSync(join(root, 'abc', 'subagents'), { recursive: true });
  writeFileSync(join(root, 'abc', 'subagents', 'agent-x1.jsonl'), '');
  writeFileSync(join(root, 'abc', 'subagents', 'agent-x1.meta.json'), '{"agentType":"Explore"}');
  writeFileSync(join(root, 'abc', 'subagents', 'agent-x2.jsonl'), '');
  assert.deepEqual(subagentsOf(file), [
    { id: 'x1', path: join(root, 'abc', 'subagents', 'agent-x1.jsonl'), meta: { agentType: 'Explore' } },
    { id: 'x2', path: join(root, 'abc', 'subagents', 'agent-x2.jsonl'), meta: null },
  ]);
});

test('each() parses chunk by chunk, keeping lines and accents whole across chunk edges', () => {
  const file = join(tmp(), 't.jsonl');
  const lines = Array.from({ length: 50 }, (_, i) => ({ i, text: `ligne ${i} été ✔ ${'x'.repeat(i)}` }));
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n{"partial":');
  const tail = new Tail(file, { chunkBytes: 7 });
  const seen = [];
  tail.each((line) => seen.push(line));
  assert.deepEqual(seen, lines);
  appendFileSync(file, '1}\n');
  tail.each((line) => seen.push(line));
  assert.deepEqual(seen.at(-1), { partial: 1 });
});

import { recentSubagents } from '../server/transcripts.mjs';

test('a session lists its running subagents and the ones that finished in the last ten minutes', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, utimesSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = mkdtempSync(join(tmpdir(), 'sub-'));
  const dir = join(root, 's1', 'subagents');
  mkdirSync(dir, { recursive: true });
  const now = Date.parse('2026-12-09T10:00:00Z');
  const put = (id, meta, ageMin) => {
    writeFileSync(join(dir, `agent-${id}.jsonl`), '');
    writeFileSync(join(dir, `agent-${id}.meta.json`), JSON.stringify(meta));
    const t = new Date(now - ageMin * 60_000);
    utimesSync(join(dir, `agent-${id}.jsonl`), t, t);
  };
  put('run', { description: 'Cherche', agentType: 'Explore', toolUseId: 't1' }, 30);
  put('done', { description: 'Revue', agentType: 'general-purpose', finished: true, toolUseId: 't2' }, 4);
  put('old', { description: 'Vieux', finished: true }, 60);
  assert.deepEqual(recentSubagents(join(root, 's1.jsonl'), now), [
    { id: 'run', description: 'Cherche', agentType: 'Explore', toolUseId: 't1', isRunning: true },
    { id: 'done', description: 'Revue', agentType: 'general-purpose', toolUseId: 't2', isRunning: false },
  ]);
});
