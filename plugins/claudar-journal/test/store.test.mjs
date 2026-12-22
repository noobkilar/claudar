import './tmp.mjs';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { appendAnswer, readAnswers, readStatuses, statusEntryFromJira, writeStatus } from '../src/store.mjs';

const run = promisify(execFile);
const STORE = new URL('../src/store.mjs', import.meta.url).href;
const CHANGELOG = JSON.parse(readFileSync(new URL('./fixtures/jira-changelog.json', import.meta.url), 'utf8'));

beforeEach(() => {
  process.env.CLAUDAR_JOURNAL_DIR = mkdtempSync(join(tmpdir(), 'dj-store-'));
});

test('a connector response becomes the transitions of the ticket', () => {
  const entry = statusEntryFromJira(CHANGELOG);
  assert.equal(entry.current, 'In Development');
  assert.deepEqual(entry.transitions, [{ from: 'Nouveau', to: 'In Development', at: '2026-11-07T03:32:26.964Z' }]);
  assert.match(entry.fetchedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test('a written status is read back, and the file is replaced whole', () => {
  writeStatus('ABC-2', statusEntryFromJira(CHANGELOG));
  writeStatus('ABC-1', { transitions: [], current: 'Done', fetchedAt: '2026-11-06T00:00:00Z' });
  const statuses = readStatuses();
  assert.equal(statuses['ABC-2'].current, 'In Development');
  assert.equal(statuses['ABC-1'].current, 'Done');
});

test('two answers appended at once both survive, and the latest per target wins', async () => {
  const append = (value) =>
    run(process.execPath, ['--input-type=module', '-e', `import { appendAnswer } from '${STORE}'; appendAnswer({ day: '2026-10-22', target: 'hole:2026-10-22~12:00', kind: 'label', value: '${value}' });`], { env: process.env });
  await Promise.all([append('dîner'), append('réunion')]);
  const lines = readFileSync(join(process.env.CLAUDAR_JOURNAL_DIR, 'answers.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  appendAnswer({ day: '2026-10-22', target: 'hole:2026-10-22~12:00', kind: 'label', value: 'pause' });
  const latest = readAnswers('2026-10-22');
  assert.equal(latest.length, 1);
  assert.equal(latest[0].value, 'pause');
});

test('a connector response also keeps the ticket title and assignee', () => {
  const entry = statusEntryFromJira({ fields: { summary: 'Fuite de cache entre compagnies', status: { name: 'Done' }, assignee: { displayName: 'Dev One' } }, changelog: { histories: [] } });
  assert.equal(entry.title, 'Fuite de cache entre compagnies');
  assert.equal(entry.assignee, 'Dev One');
  assert.equal(statusEntryFromJira({ fields: { status: { name: 'Done' } } }).title, null);
});
