import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyTasks, applyTaskLine, tasksNow, runningOf } from '../server/bgtasks.mjs';

const use = (id, name, input, at = '2026-12-10T10:00:00Z') => ({ type: 'assistant', timestamp: at, message: { content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, text, at = '2026-12-10T10:00:01Z') => ({ type: 'user', timestamp: at, message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
const notice = (body, at = '2026-12-10T10:05:00Z', type = 'user') => ({ type, timestamp: at, message: { content: `<task-notification>${body}</task-notification>` } });
const run = (lines) => lines.reduce((t, l) => applyTaskLine(t, l), emptyTasks());
const NOW = Date.parse('2026-12-10T10:06:00Z');

test('a background command runs from its result until its notification', () => {
  const tasks = run([
    use('u1', 'Bash', { command: 'sleep 60', description: 'Wait for the pipeline', run_in_background: true }),
    result('u1', 'Command running in background with ID: bqyxr2tir. Output is being written to: /tmp/x'),
  ]);
  assert.deepEqual(tasksNow(tasks, { now: NOW }).map((t) => [t.id, t.kind, t.state, t.description]), [['bqyxr2tir', 'command', 'running', 'Wait for the pipeline']]);
  applyTaskLine(tasks, notice('<task-id>bqyxr2tir</task-id><status>failed</status><summary>Background command "Wait" failed with exit code 1</summary>'));
  const [task] = tasksNow(tasks, { now: NOW });
  assert.equal(task.state, 'failed');
  assert.match(task.summary, /exit code 1/);
});

test('a foreground command is no task', () => {
  const tasks = run([use('u1', 'Bash', { command: 'ls' }), result('u1', 'a b')]);
  assert.deepEqual(tasksNow(tasks, { now: NOW }), []);
});

test('a monitor keeps its last event and expires on time', () => {
  const tasks = run([
    use('m1', 'Monitor', { command: 'x', description: 'Wait for checkov', timeout_ms: 1 }),
    result('m1', 'Monitor started (task bzfnfys93, expires in 2m 30s unless the source ends first)'),
    notice('<task-id>bzfnfys93</task-id><summary>Monitor event</summary><event>product=created</event>', '2026-12-10T10:01:00Z', 'api-request-blob'),
  ]);
  const [live] = tasksNow(tasks, { now: Date.parse('2026-12-10T10:02:00Z') });
  assert.deepEqual([live.kind, live.state, live.lastEvent], ['monitor', 'running', 'product=created']);
  assert.equal(tasksNow(tasks, { now: Date.parse('2026-12-10T10:03:00Z') })[0].state, 'expired');
});

test('a background agent follows its own transcript, and TaskStop stops a command', () => {
  const tasks = run([
    use('a1', 'Agent', { description: 'Alan review', subagent_type: 'alan-agent', run_in_background: true }),
    result('a1', 'Async agent launched successfully. agentId: a743d1aa8db8457c0 (internal ID)'),
    use('b1', 'Bash', { command: 'tail -f x', run_in_background: true }),
    result('b1', 'Command running in background with ID: bk1'),
    use('s1', 'TaskStop', { task_id: 'bk1' }),
  ]);
  const byId = Object.fromEntries(tasksNow(tasks, { now: NOW, isAgentRunning: () => true }).map((t) => [t.id, t]));
  assert.equal(byId.a743d1aa8db8457c0.state, 'running');
  assert.equal(byId.a743d1aa8db8457c0.agentType, 'alan-agent');
  assert.equal(byId.bk1.state, 'stopped');
  assert.equal(tasksNow(tasks, { now: NOW, isAgentRunning: () => false }).find((t) => t.kind === 'agent').state, 'completed');
});

test('a command whose process is gone is over before its notification, and old ones drop off', () => {
  const tasks = run([use('u1', 'Bash', { command: 'x', run_in_background: true }), result('u1', 'with ID: bgone')]);
  assert.equal(tasksNow(tasks, { now: NOW, liveIds: new Set() })[0].state, 'completed');
  assert.equal(tasksNow(tasks, { now: NOW, liveIds: new Set(['bgone']) })[0].state, 'running');
  assert.deepEqual(tasksNow(tasks, { now: Date.parse('2026-12-10T11:00:00Z'), liveIds: new Set() }), []);
});

test('the same notification seen twice changes nothing', () => {
  const tasks = run([use('u1', 'Bash', { command: 'x', run_in_background: true }), result('u1', 'with ID: b2'),
    notice('<task-id>b2</task-id><status>completed</status><summary>first</summary>'),
    notice('<task-id>b2</task-id><status>killed</status><summary>second</summary>', '2026-12-10T10:05:30Z', 'api-request-blob')]);
  assert.deepEqual([tasksNow(tasks, { now: NOW })[0].state, tasksNow(tasks, { now: NOW })[0].summary], ['completed', 'first']);
});

test('a session at rest with a task or an agent still out waits on them; a working one does not', async () => {
  const { waitingOnOf } = await import('../server/hub.mjs');
  const tasks = [{ id: 'b1', kind: 'command', state: 'running', description: 'Wait for CI' }, { id: 'b2', kind: 'command', state: 'completed', description: 'old' }];
  const subagents = [{ id: 'a1', isRunning: true, description: 'Review' }, { id: 'a2', isRunning: false, description: 'done' }];
  assert.deepEqual(waitingOnOf('idle', tasks, subagents).map((w) => w.description), ['Wait for CI', 'Review']);
  assert.deepEqual(waitingOnOf('working', tasks, subagents), []);
  assert.deepEqual(waitingOnOf('done', [], []), []);
});

test('without /proc (macOS) there is no list of live tasks, and nothing throws', async () => {
  const { liveTasks } = await import('../server/tests.mjs');
  const missing = () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); };
  assert.equal(liveTasks({ pids: missing }), null);
});

test('a foreground Bash call is the running command until its result comes', () => {
  const tasks = emptyTasks();
  applyTaskLine(tasks, { timestamp: '2026-12-10T10:00:00Z', type: 'assistant', message: { content: [{ type: 'tool_use', id: 'f1', name: 'Bash', input: { command: 'node --test test/*.test.mjs', description: 'Suite' } }] } });
  assert.equal(tasks.foreground.id, 'f1');
  assert.equal(tasks.foreground.command, 'node --test test/*.test.mjs');
  applyTaskLine(tasks, { timestamp: '2026-12-10T10:00:03Z', type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'f1', content: 'ℹ pass 3' }] } });
  assert.equal(tasks.foreground, null);
});

test('runningOf lists tests, background tasks, watches and agents at work, a short foreground call left out', () => {
  const now = Date.parse('2026-12-10T10:01:00Z');
  const tasks = [
    { id: 'b1', kind: 'command', command: 'bunx vitest --run', description: 'Unit tests', state: 'running', startedAt: '2026-12-10T10:00:00Z' },
    { id: 'b2', kind: 'command', command: 'bash acme/scripts/setup.sh', description: 'Setup', state: 'running', startedAt: '2026-12-10T10:00:10Z' },
    { id: 'm1', kind: 'monitor', description: 'Wait for CI', state: 'running', startedAt: '2026-12-10T10:00:20Z' },
    { id: 'a1', kind: 'agent', description: 'Review', state: 'running', startedAt: '2026-12-10T10:00:30Z' },
    { id: 'old', kind: 'command', command: 'pytest', description: 'Done', state: 'completed', startedAt: '2026-12-10T09:00:00Z' },
  ];
  const subagents = [{ id: 'a1', isRunning: true, description: 'Review' }, { id: 'a2', isRunning: true, description: 'Explore' }, { id: 'a3', isRunning: false, description: 'Old' }];
  const foreground = { id: 'f1', command: 'node --test test/a.test.mjs', description: 'Tests de Claudar', startedAt: '2026-12-10T10:00:50Z' };
  assert.deepEqual(runningOf({ status: 'working', tasks, foreground, subagents, now }).map((r) => [r.kind, r.id, r.text]), [
    ['test', 'f1', 'Tests de Claudar'],
    ['test', 'b1', 'Unit tests'],
    ['task', 'b2', 'Setup'],
    ['watch', 'm1', 'Wait for CI'],
    ['agent', 'a1', 'Review'],
    ['agent', 'a2', 'Explore'],
  ]);
  assert.equal(runningOf({ status: 'working', tasks: [], foreground: { ...foreground, startedAt: '2026-12-10T10:00:58Z' }, subagents: [], now }).length, 0);
  assert.equal(runningOf({ status: 'idle', tasks: [], foreground, subagents: [], now }).length, 0);
});

test('a watch with no process of its own keeps running until it expires or is notified', () => {
  const tasks = run([use('u9', 'Monitor', { description: 'Watch' }), result('u9', 'Monitor started (task m9, expires in 2m 0s)')]);
  const now = Date.parse('2026-12-10T10:01:00Z');
  assert.equal(tasksNow(tasks, { liveIds: new Set(), now })[0].state, 'running');
  assert.equal(tasksNow(tasks, { liveIds: new Set(), now: Date.parse('2026-12-10T10:03:00Z') })[0].state, 'expired');
});

test('an agent launched in the background without saying so is a task; one that answered in the call is not', () => {
  const tasks = run([
    use('a1', 'Agent', { description: 'Audit' }),
    result('a1', 'Async agent launched successfully. agentId: aaa111 (internal ID)'),
    use('a2', 'Agent', { description: 'Inline' }),
    result('a2', 'The report, which quotes agentId: bbb222'),
  ]);
  assert.deepEqual(tasksNow(tasks, { now: NOW }).map((t) => [t.id, t.kind, t.description, t.state]), [['aaa111', 'agent', 'Audit', 'running']]);
});

test('every agent a resting session waits on is listed in its tasks, a resumed or nested one included', async () => {
  const { withWaitedAgents, waitingOnOf } = await import('../server/hub.mjs');
  const tasks = [{ id: 'a1', kind: 'agent', description: 'Resumed', state: 'completed' }, { id: 'b1', kind: 'command', description: 'Wait for CI', state: 'running' }];
  const subagents = [{ id: 'a1', isRunning: true, description: 'Resumed', agentType: 'claude' }, { id: 'a2', isRunning: true, description: 'Nested', agentType: null }, { id: 'a3', isRunning: false, description: 'Old' }];
  const listed = withWaitedAgents('idle', tasks, subagents);
  assert.deepEqual(listed.map((t) => [t.id, t.state]), [['a1', 'running'], ['a2', 'running'], ['b1', 'running']]);
  assert.deepEqual(waitingOnOf('idle', listed, subagents).map((w) => w.id), ['a1', 'a2', 'b1']);
  assert.equal(withWaitedAgents('working', tasks, subagents), tasks);
});
