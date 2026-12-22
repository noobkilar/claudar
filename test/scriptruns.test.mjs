import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scriptRunsOf, assignTasks, recentlyEnded } from '../server/scriptruns.mjs';
import { scriptTitleOf } from '../web/format.js';

const use = (id, command, extra = {}, at = '2026-12-09T20:00:00Z') => ({ type: 'assistant', timestamp: at, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command, ...extra } }] } });
const result = (id, content, at = '2026-12-09T20:00:05Z', isError = false) => ({ type: 'user', timestamp: at, message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] } });

test('scriptRunsOf: every Bash command but the tests and the background ones, newest first, with how it ended', () => {
  const runs = scriptRunsOf([
    use('a', 'git status', { description: 'État du dépôt' }),
    result('a', 'On branch main'),
    use('b', 'bun x vitest --run'),
    result('b', 'Tests 3 passed'),
    use('c', 'node scripts/build.mjs', { description: 'Construire la page' }, '2026-12-09T20:01:00Z'),
    result('c', 'boom', '2026-12-09T20:01:09Z', true),
    use('d', 'sleep 60', { run_in_background: true }, '2026-12-09T20:02:00Z'),
    result('d', 'Command running in background with ID: b7x2k9. Output is being written to …', '2026-12-09T20:02:00Z'),
    use('e', 'bash acme/scripts/setup.sh', {}, '2026-12-09T20:03:00Z'),
  ]);
  assert.deepEqual(runs.map((r) => [r.id, r.state]), [['e', 'running'], ['c', 'failed'], ['a', 'ended']]);
  assert.equal(runs.find((r) => r.id === 'c').endedAt, '2026-12-09T20:01:09Z');
  assert.equal(runs.find((r) => r.id === 'a').output, 'On branch main');
  assert.equal(runs.find((r) => r.id === 'a').description, 'État du dépôt');
});

test('a background command belongs to Tâches, unless it failed to start', () => {
  const runs = scriptRunsOf([
    use('pending', 'sleep 60', { run_in_background: true }),
    use('refused', 'sleep 90', { run_in_background: true }),
    result('refused', 'Permission denied', '2026-12-09T20:00:05Z', true),
  ]);
  assert.deepEqual(runs.map((r) => [r.id, r.state]), [['refused', 'failed']]);
});

test('scriptRunsOf skips other tools and sidechains', () => {
  const sub = { ...use('s', 'ls'), isSidechain: true };
  const read = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'r', name: 'Read', input: { file_path: '/x' } }] } };
  assert.deepEqual(scriptRunsOf([sub, read]), []);
});

test('assignTasks: a background run keeps its task, foreground ones take the rest in start order', () => {
  const runs = [
    { id: 'late', at: '2026-12-09T20:03:00Z', state: 'running', isBackground: false },
    { id: 'bg', at: '2026-12-09T20:01:00Z', state: 'running', isBackground: true, task: 'bgtask' },
    { id: 'early', at: '2026-12-09T20:02:00Z', state: 'running', isBackground: false },
    { id: 'old', at: '2026-12-09T19:00:00Z', state: 'ended' },
  ];
  const tasks = [{ task: 'second', bornAt: 2000 }, { task: 'bgtask', bornAt: 500 }, { task: 'first', bornAt: 1000 }];
  const out = Object.fromEntries(assignTasks(runs, tasks).map((r) => [r.id, r.task ?? null]));
  assert.deepEqual(out, { late: 'second', bg: 'bgtask', early: 'first', old: null });
});

test('assignTasks: a foreground run with no task left is no longer live', () => {
  const out = assignTasks([{ id: 'x', at: '2026-12-09T20:00:00Z', state: 'running', isBackground: false }], []);
  assert.equal(out[0].task ?? null, null);
  assert.equal(out[0].isLive, false);
});

test('scriptTitleOf: the description, else the command\'s first line', () => {
  assert.equal(scriptTitleOf({ description: 'Lancer le setup', command: 'bash setup.sh' }), 'Lancer le setup');
  assert.equal(scriptTitleOf({ command: 'cd x && make\nmore' }), 'cd x && make');
});

test('commandOfShell: the command Claude Code\'s shell evals, unquoted', async () => {
  const { commandOfShell } = await import('../server/scriptruns.mjs');
  const cmd = "/bin/bash -c source /x.sh 2>/dev/null || true && { 'eval' 'case x in *) ;; esac' 2>/dev/null || :; } && eval 'cd /a; echo '\"'\"'hi'\"'\"' && sleep 5' < /dev/null && pwd -P >| /tmp/claude-9f46-cwd ";
  assert.equal(commandOfShell(cmd), "cd /a; echo 'hi' && sleep 5");
  assert.equal(commandOfShell('/bin/bash -c ls'), null);
});

test('assignTasks: a task whose shell names the command goes to that run, whatever the order', () => {
  const runs = [
    { id: 'a', at: '2026-12-09T20:00:00Z', state: 'running', command: 'git status' },
    { id: 'b', at: '2026-12-09T20:00:01Z', state: 'running', command: 'sleep 9' },
  ];
  const tasks = [{ task: 'one', bornAt: 1, command: 'sleep 9' }, { task: 'two', bornAt: 2, command: 'rtk git status' }];
  assert.deepEqual(assignTasks(runs, tasks).map((r) => r.task), ['two', 'one']);
});

test('the bottom keeps a script ten minutes after it ends, like Tâches; older ones are in the history only', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const runs = [
    { id: 'a', state: 'running', at: '2026-12-10T11:00:00Z', endedAt: null },
    { id: 'b', state: 'ended', at: '2026-12-10T11:50:00Z', endedAt: '2026-12-10T11:55:00Z' },
    { id: 'c', state: 'failed', at: '2026-12-10T11:40:00Z', endedAt: '2026-12-10T11:45:00Z' },
  ];
  assert.deepEqual(recentlyEnded(runs, { now }).map((r) => r.id), ['b']);
});
