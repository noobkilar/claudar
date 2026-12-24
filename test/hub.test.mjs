import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../server/hub.mjs';
import { HerdrError } from '../server/herdr.mjs';
import { PING_TEXT } from '../server/pings.mjs';
import { useProfile } from '../server/profile.mjs';

useProfile({});

const today = new Date().toISOString();
const line = (o) => `${JSON.stringify({ timestamp: today, ...o })}\n`;
const userLine = (text) => line({ type: 'user', message: { role: 'user', content: text } });
const agentOf = (pane, session, status = 'idle') => ({ pane_id: pane, agent: 'claude', agent_status: status, agent_session: { value: session }, terminal_title_stripped: `T ${pane}`, cwd: '/x' });

function setup(agents, { now } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'hub-'));
  mkdirSync(join(root, '-proj'));
  const readingDir = mkdtempSync(join(tmpdir(), 'reading-'));
  const herdr = { agents, isDown: false, snapshot: async () => { if (herdr.isDown) throw new HerdrError('unavailable', 'down'); return { agents: herdr.agents, panes: [], tabs: [] }; } };
  const hub = createHub({ herdr, root, readingDir, pollMs: 10_000, ...(now && { now }) });
  return { root, hub, herdr, readingDir, file: (s) => join(root, '-proj', `${s}.jsonl`) };
}

test('a new pane appears in rows on the next poll', async () => {
  const { hub, herdr } = setup([]);
  await hub.poll();
  assert.equal(hub.rows().attended.length + hub.rows().unattended.length, 0);
  herdr.agents = [agentOf('w1:p1', 's1')];
  await hub.poll();
  assert.equal(hub.rows().unattended[0].pane, 'w1:p1');
});

test('appended transcript lines emit entries for that session only', async () => {
  const { hub, file } = setup([agentOf('w1:p1', 's1'), agentOf('w1:p2', 's2')]);
  writeFileSync(file('s1'), '');
  writeFileSync(file('s2'), '');
  await hub.poll();
  const seen = [];
  hub.on('entries', (e) => seen.push(e));
  appendFileSync(file('s1'), userLine('hello'));
  await hub.poll();
  assert.deepEqual(seen.map((e) => [e.sessionId, e.entries.map((x) => x.text)]), [['s1', ['hello']]]);
  assert.equal(hub.rows().attended[0].sessionId, 's1');
});

test('a pane with no transcript yet has zero tokens, then gains them when the file appears', async () => {
  const { hub, file } = setup([agentOf('w1:p1', 's1')]);
  await hub.poll();
  assert.equal(hub.rows().unattended[0].weighted, 0);
  assert.deepEqual(hub.session('s1').entries, []);
  writeFileSync(file('s1'), userLine('hi') + line({ type: 'assistant', message: { id: 'm1', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: 'yo' }] } }));
  await hub.poll();
  assert.equal(hub.rows().attended[0].weighted, 15);
});

test('polled is emitted even when the rows did not change', async () => {
  const { hub, herdr } = setup([agentOf('w1:p1', 's1')]);
  const seen = [];
  hub.on('rows', () => seen.push('rows'));
  hub.on('polled', (rows) => seen.push(`polled ${rows.unattended[0].pane}`));
  await hub.poll();
  await hub.poll();
  assert.deepEqual(seen, ['rows', 'polled w1:p1', 'polled w1:p1']);
  herdr.isDown = true;
  await hub.poll();
  assert.equal(seen.filter((e) => e.startsWith('polled')).length, 2);
});

test('herdr unavailable sets herdrUp false and recovers', async () => {
  const { hub, herdr } = setup([agentOf('w1:p1', 's1')]);
  herdr.isDown = true;
  await hub.poll();
  assert.equal(hub.rows().herdrUp, false);
  herdr.isDown = false;
  await hub.poll();
  assert.equal(hub.rows().herdrUp, true);
});

test('a ping and its reply emit no entry', async () => {
  const { hub, file } = setup([agentOf('w1:p1', 's1')]);
  writeFileSync(file('s1'), userLine('real'));
  await hub.poll();
  appendFileSync(file('s1'), userLine(PING_TEXT) + line({ type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'ok' }] } }));
  await hub.poll();
  assert.deepEqual(hub.session('s1').entries.map((e) => e.text), ['real']);
});

test('a notice Claude Code appends to every transcript does not move the last activity', async () => {
  const { hub, file } = setup([agentOf('w1:p1', 's1')]);
  writeFileSync(file('s1'), line({ type: 'user', timestamp: '2026-12-18T20:00:00.000Z', message: { role: 'user', content: 'real' } }));
  await hub.poll();
  appendFileSync(file('s1'), line({ type: 'system', subtype: 'informational', timestamp: '2026-12-19T03:57:19.000Z', content: 'Plugins: x@y installed and active.' }));
  await hub.poll();
  const activity = () => [...hub.rows().attended, ...hub.rows().unattended].find((r) => r.sessionId === 's1').lastActivityAt;
  assert.equal(activity(), '2026-12-18T20:00:00.000Z');
  appendFileSync(file('s1'), line({ type: 'assistant', timestamp: '2026-12-19T04:00:00.000Z', message: { id: 'm2', content: [{ type: 'text', text: 'ok' }] } }));
  await hub.poll();
  assert.equal(activity(), '2026-12-19T04:00:00.000Z');
});

test('the reading file of a pane is reported with its session', async () => {
  const { hub, file, readingDir } = setup([agentOf('w1:p1', 's1')]);
  writeFileSync(file('s1'), '');
  writeFileSync(join(readingDir, 'w1:p1.json'), JSON.stringify({ sentences: ['A.', 'B.'], current: 1 }));
  await hub.poll();
  assert.deepEqual(hub.session('s1').reading, { sentences: ['A.', 'B.'], current: 1 });
});

test('a remote_session_change with a url marks the session reachable', async () => {
  const { hub, file } = setup([agentOf('w1:p1', 's1')]);
  writeFileSync(file('s1'), userLine('x') + line({ type: 'attachment', attachment: { type: 'remote_session_change', url: 'https://claude.ai/code/session_1' } }));
  await hub.poll();
  assert.equal(hub.rows().attended[0].isRemoteReachable, true);
});

test('live sessions on the same branch count each other', async () => {
  const { hub, file } = setup([agentOf('w1:p1', 's1'), agentOf('w1:p2', 's2')]);
  writeFileSync(file('s1'), line({ type: 'user', gitBranch: 'stories/ABC-7-x', message: { content: 'a' } }));
  writeFileSync(file('s2'), line({ type: 'user', gitBranch: 'stories/ABC-7-x', message: { content: 'b' } }));
  await hub.poll();
  const rows = hub.rows().attended;
  assert.deepEqual(rows.map((r) => [r.subject.key, r.sameSubjectCount]), [['ticket:ABC-7', 2], ['ticket:ABC-7', 2]]);
});

test("the profile's ticket prefixes decide which branches name a ticket", async (t) => {
  t.after(() => useProfile({}));
  useProfile({ ticketPrefixes: ['ABC'] });
  const { hub, file } = setup([agentOf('w1:p1', 's1'), agentOf('w1:p2', 's2')]);
  writeFileSync(file('s1'), line({ type: 'user', gitBranch: 'stories/ABC-7-x', message: { content: 'a' } }));
  writeFileSync(file('s2'), line({ type: 'user', gitBranch: 'ops/UTF-8-names', message: { content: 'b' } }));
  await hub.poll();
  assert.deepEqual(hub.rows().attended.map((r) => r.subject.key).sort(), ['branch:x:ops/UTF-8-names', 'ticket:ABC-7']);
});

test("today's tokens start again from zero after midnight", async () => {
  let clock = Date.now();
  const { hub, file } = setup([agentOf('w1:p1', 's1')], { now: () => clock });
  writeFileSync(file('s1'), line({ type: 'assistant', message: { id: 'm1', model: 'claude-opus-5-5', usage: { input_tokens: 100, output_tokens: 50 } } }));
  await hub.poll();
  const row = () => [...hub.rows().attended, ...hub.rows().unattended][0];
  assert.ok(row().weighted > 0);
  clock += 24 * 3_600_000;
  await hub.poll();
  assert.equal(row().weighted, 0);
  assert.equal(hub.session('s1').usage.today.weighted, 0);
});

test('an AskUserQuestion stays pending until its tool_result', async () => {
  const { pendingQuestionAfter } = await import('../server/hub.mjs');
  const ask = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_1', name: 'AskUserQuestion' }] } };
  let p = pendingQuestionAfter(null, ask);
  assert.equal(p, 'toolu_1');
  p = pendingQuestionAfter(p, { type: 'assistant', message: { content: [{ type: 'thinking', thinking: '' }] } });
  assert.equal(p, 'toolu_1');
  p = pendingQuestionAfter(p, { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_9' }] } });
  assert.equal(p, 'toolu_1');
  assert.equal(pendingQuestionAfter(p, { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1' }] } }), null);
  assert.equal(pendingQuestionAfter(null, { ...ask, isSidechain: true }), null);
});

const clearLine = (sessionId, ...ids) => `${JSON.stringify({ type: 'derived-from', v: 1, sessionId, sessions: ids.map((id) => ({ type: 'claude_code_session', id, via: 'clear' })) })}\n`;
const rowsOf = (hub) => [...hub.rows().attended, ...hub.rows().unattended];
const clearedEvents = (hub) => {
  const seen = [];
  hub.on('cleared', (e) => seen.push(e));
  return seen;
};

test('a /clear is announced once, before the rows, and kept on the session', async () => {
  const { hub, herdr, file } = setup([agentOf('w1:p1', 's1')]);
  writeFileSync(file('s1'), userLine('a'));
  await hub.poll();
  assert.deepEqual(rowsOf(hub)[0].clearedFrom, []);
  const order = [];
  hub.on('cleared', () => order.push('cleared'));
  hub.on('rows', () => order.push('rows'));
  const seen = clearedEvents(hub);
  herdr.agents = [agentOf('w1:p1', 's2')];
  writeFileSync(file('s2'), clearLine('s2', 's1'));
  await hub.poll();
  await hub.poll();
  assert.deepEqual(seen, [{ from: ['s1'], to: 's2' }]);
  assert.deepEqual(order.slice(0, 2), ['cleared', 'rows']);
  assert.deepEqual(rowsOf(hub)[0].clearedFrom, ['s1']);
  assert.deepEqual(hub.session('s2').clearedFrom, ['s1']);
});

test('a transcript that appears after the pane changed id is still announced', async () => {
  const { hub, herdr, file } = setup([agentOf('w1:p1', 's1')]);
  await hub.poll();
  const seen = clearedEvents(hub);
  herdr.agents = [agentOf('w1:p1', 's2')];
  await hub.poll();
  writeFileSync(file('s2'), '');
  await hub.poll();
  appendFileSync(file('s2'), clearLine('s2', 's1'));
  await hub.poll();
  assert.deepEqual(seen, [{ from: ['s1'], to: 's2' }]);
});

test('an id still live on another pane is not announced as cleared', async () => {
  const { hub, herdr, file } = setup([agentOf('w1:p1', 's1')]);
  await hub.poll();
  const seen = clearedEvents(hub);
  herdr.agents = [agentOf('w1:p1', 's2'), agentOf('w1:p2', 's1')];
  writeFileSync(file('s2'), clearLine('s2', 's1'));
  await hub.poll();
  await hub.poll();
  assert.deepEqual(seen, []);
});

test('a derived-from appended by /resume moves nothing', async () => {
  const { hub, herdr, file } = setup([agentOf('w1:p1', 's3')]);
  writeFileSync(file('s1'), userLine('a'));
  writeFileSync(file('s3'), userLine('c'));
  await hub.poll();
  const seen = clearedEvents(hub);
  appendFileSync(file('s1'), clearLine('s1', 's2'));
  herdr.agents = [agentOf('w1:p1', 's1')];
  await hub.poll();
  await hub.poll();
  assert.deepEqual(seen, []);
  assert.deepEqual(rowsOf(hub)[0].clearedFrom, []);
});

test('two /clear between polls reach the first session through the middle one', async () => {
  const { hub, herdr, file } = setup([agentOf('w1:p1', 's1')]);
  writeFileSync(file('s1'), userLine('a'));
  await hub.poll();
  const seen = clearedEvents(hub);
  writeFileSync(file('s2'), clearLine('s2', 's1'));
  writeFileSync(file('s3'), clearLine('s3', 's2'));
  herdr.agents = [agentOf('w1:p1', 's3')];
  await hub.poll();
  assert.deepEqual(seen, [{ from: ['s1', 's2'], to: 's3' }]);
  assert.deepEqual(rowsOf(hub)[0].clearedFrom, ['s1', 's2']);
});

test('the conversation before a /clear can be read, also by a hub that never saw it live', async () => {
  const { hub, herdr, root, file } = setup([agentOf('w1:p1', 's1')]);
  writeFileSync(file('s1'), userLine('before'));
  await hub.poll();
  writeFileSync(file('s2'), clearLine('s2', 's1'));
  herdr.agents = [agentOf('w1:p1', 's2')];
  await hub.poll();
  const restarted = createHub({ herdr, root, pollMs: 10_000 });
  await restarted.poll();
  const seen = [];
  for (const each of [hub, restarted]) each.on('entries', (e) => seen.push(e));
  for (const each of [hub, restarted]) {
    const previous = each.previousOf('s2');
    assert.equal(previous.sessionId, 's1');
    assert.deepEqual(previous.entries.map((e) => e.text), ['before']);
  }
  assert.deepEqual(seen, []);
});

test('there is no previous conversation without a /clear or without its transcript', async () => {
  const { hub, file } = setup([agentOf('w1:p1', 's2'), agentOf('w1:p2', 's3')]);
  writeFileSync(file('s2'), clearLine('s2', 's1'));
  writeFileSync(file('s3'), userLine('a'));
  await hub.poll();
  assert.equal(hub.previousOf('s2'), null);
  assert.equal(hub.previousOf('s3'), null);
  assert.equal(hub.previousOf('unknown'), null);
});

test('a session gone for half an hour is forgotten', async () => {
  let clock = Date.now();
  const { hub, herdr } = setup([agentOf('w1:p1', 's1')], { now: () => clock });
  await hub.poll();
  herdr.agents = [];
  await hub.poll();
  assert.ok(hub.session('s1'), 'still readable right after it closed');
  clock += 31 * 60_000;
  await hub.poll();
  assert.equal(hub.session('s1'), null);
});

test('a closed session is read back by its id, and nothing else by another name', async () => {
  const { hub, file } = setup([]);
  const id = '33333333-3333-3333-3333-333333333333';
  writeFileSync(file(id), userLine('ce que tu as fait'));
  assert.deepEqual(hub.transcriptOf(id).entries.map((e) => e.text), ['ce que tu as fait']);
  for (const bad of ['../x', 'unknown', '', '44444444-4444-4444-4444-444444444444']) assert.equal(hub.transcriptOf(bad), null, bad);
});

test('a claude blocked before it has a session id is held, not a row', async () => {
  const waiting = { pane_id: 'w3:p2', agent: 'claude', agent_status: 'blocked', cwd: '/srv/repo', workspace_id: 'w3' };
  const { hub, herdr } = setup([waiting, { ...waiting, pane_id: 'w3:p3', agent_status: 'idle' }, agentOf('w1:p1', 's1', 'blocked')]);
  await hub.poll();
  assert.deepEqual(hub.rows().held, [{ pane: 'w3:p2', cwd: '/srv/repo', workspaceId: 'w3' }]);
  assert.deepEqual([...hub.rows().attended, ...hub.rows().unattended].map((r) => r.pane), ['w1:p1']);
  herdr.agents = [{ ...agentOf('w3:p2', 's2'), workspace_id: 'w3' }];
  await hub.poll();
  assert.deepEqual(hub.held(), []);
});
