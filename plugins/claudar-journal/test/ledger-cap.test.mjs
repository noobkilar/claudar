import './tmp.mjs';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SESSION = '44444444-2222-4333-8444-555555555555';
const CALLS = 4100;
let ledgerFor;

// A busy day: one skill in the morning, then more tool calls than the view keeps.
before(async () => {
  const root = mkdtempSync(join(tmpdir(), 'dj-ledger-cap-'));
  Object.assign(process.env, { CLAUDAR_JOURNAL_DIR: join(root, 'journal'), CLAUDAR_JOURNAL_ACTIVITY_DIR: join(root, 'activity'), CLAUDE_PROJECTS_DIR: join(root, 'projects') });
  mkdirSync(process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR, { recursive: true });
  const act = (at) => JSON.stringify({ at, session: SESSION, event: 'UserPromptSubmit', repo: 'api', branch: 'main', ticket: null });
  writeFileSync(join(process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR, '2026-11-09.jsonl'), [act('2026-11-09T08:00:00Z'), act('2026-11-09T08:10:00Z')].join('\n') + '\n');
  const dir = join(process.env.CLAUDE_PROJECTS_DIR, '-api');
  mkdirSync(dir, { recursive: true });
  const call = (ms, name, input) => JSON.stringify({ type: 'assistant', timestamp: new Date(Date.parse('2026-11-09T08:00:00Z') + ms).toISOString(), message: { content: [{ type: 'tool_use', id: String(ms), name, input }] } });
  const lines = [call(0, 'Skill', { skill: 'slots' })];
  for (let i = 1; i <= CALLS; i++) lines.push(call(i * 1000, 'Read', {}));
  writeFileSync(join(dir, `${SESSION}.jsonl`), lines.join('\n') + '\n');
  ({ ledgerFor } = await import('../src/build.mjs'));
});

test('the tools table counts the whole day, even past the entries the timeline keeps', async () => {
  const [s] = (await ledgerFor('2026-11-09', 'UTC')).sessions;
  assert.deepEqual(s.tools.map((t) => [t.kind, t.name, t.count]), [['skill', 'slots', 1], ['tool', 'Read', CALLS]]);
  assert.equal(s.tools.find((t) => t.name === 'Read').first, '2026-11-09T08:00:01.000Z');
  assert.ok(s.entries.length < CALLS + 1);
  assert.equal(s.dropped, CALLS + 1 - s.entries.length);
});
