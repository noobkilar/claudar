import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBacklog, BACKLOG_ID } from '../server/backlog.mjs';

const folder = () => mkdtempSync(join(tmpdir(), 'backlog-'));

test('a task added is read back by another instance, newest fields trimmed', () => {
  const dir = folder();
  const task = createBacklog({ dir }).add({ title: '  Tests du hub ', repo: 'claudar', ticketUrl: 'https://github.com/o/r/issues/102', sessionId: 's1' });
  assert.match(task.id, BACKLOG_ID);
  assert.deepEqual({ title: task.title, note: task.note, repo: task.repo, status: task.status, ticket: task.ticket, sessionId: task.sessionId },
    { title: 'Tests du hub', note: null, repo: 'claudar', status: 'open', ticket: { url: 'https://github.com/o/r/issues/102' }, sessionId: 's1' });
  assert.deepEqual(createBacklog({ dir }).list(), { isAvailable: true, tasks: [task] });
  assert.equal(statSync(join(dir, 'backlog.json')).mode & 0o777, 0o600);
});

test('a bad title, ticket URL or status is refused', () => {
  const backlog = createBacklog({ dir: folder() });
  assert.throws(() => backlog.add({ title: '  ' }), /title/);
  assert.throws(() => backlog.add({ title: 'x'.repeat(201) }), /title/);
  for (const ticketUrl of ['javascript:alert(1)', 'https://<org>/issues', 'http://[', 'https://x:abc/']) assert.throws(() => backlog.add({ title: 'a', ticketUrl }), /ticket/, ticketUrl);
  const { id } = backlog.add({ title: 'a' });
  assert.throws(() => backlog.update(id, { status: 'later' }), /status/);
});

test('update changes what it is given, null clears, an unknown id changes nothing', () => {
  let now = Date.parse('2026-12-14T10:00:00Z');
  const backlog = createBacklog({ dir: folder(), now: () => now });
  const { id } = backlog.add({ title: 'a', note: 'n', ticketUrl: 'https://x.test/browse/ABC-1' });
  now += 60_000;
  const task = backlog.update(id, { status: 'done', ticketUrl: null });
  assert.deepEqual([task.title, task.note, task.status, task.ticket, task.updatedAt], ['a', 'n', 'done', null, '2026-12-14T10:01:00.000Z']);
  assert.equal(backlog.update('ffffff', { title: 'b' }), null);
  assert.equal(backlog.remove('ffffff'), false);
  assert.equal(backlog.remove(id), true);
  assert.equal(backlog.update(id, { title: 'back' }), null);
});

test('an unreadable file is said as such and never written over', () => {
  const dir = folder();
  writeFileSync(join(dir, 'backlog.json'), '{');
  const backlog = createBacklog({ dir });
  assert.deepEqual(backlog.list(), { isAvailable: false, why: 'unreadable', tasks: [] });
  assert.throws(() => backlog.add({ title: 'a' }), { code: 'unreadable_backlog' });
  assert.equal(readFileSync(join(dir, 'backlog.json'), 'utf8'), '{');
  writeFileSync(join(dir, 'backlog.json'), '{"tasks":[null]}');
  assert.equal(backlog.list().why, 'unreadable');
});
