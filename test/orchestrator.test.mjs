import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TOOLS, REPORT_BRIEF, createOrchestrator, flowLaunchArgs, migrateOrchestrators } from '../server/orchestrator.mjs';
import { orchestratorRoutes } from '../server/orchestratorroutes.mjs';
import { createFlowWork } from '../server/flowwork.mjs';
import { REPORT_LAUNCH_ARGS, missionArgs } from '../server/missions.mjs';
import { handleMcp } from '../server/mcp.mjs';

const briefed = (prompt) => `${prompt}\n\n${REPORT_BRIEF}`;
const T0 = Date.parse('2026-12-09T20:00:00Z');
const row = (sessionId, status, over = {}) => ({ sessionId, pane: `w1:${sessionId}`, title: `Titre ${sessionId}`, contextTitle: `Titre ${sessionId}`, cwd: `/home/x/${sessionId}`, status, lastActivityAt: new Date(T0).toISOString(), workspace: { label: 'ai' }, ...over });

const prompt = (typed = '') => `${'─'.repeat(20)}\n❯ ${typed}\n${'─'.repeat(20)}`;

// Two orchestrators: o1 owns a, o2 owns b; c runs outside both.
function setup({ rows = [row('a', 'idle'), row('b', 'working'), row('c', 'idle')], entries = {}, dirty = [], launch = async () => {}, isDirty = async (cwd) => dirty.includes(cwd), isAlone = async () => true, names = new Map(), deliver, busy = [], read = async () => prompt(), hasAgent = async () => true, loadFlow } = {}) {
  const closed = [];
  let clock = T0;
  const sent = [];
  const missions = [];
  const delivered = [];
  const answered = [];
  const warned = [];
  const folders = new Set(['api', 'api-GH-3', 'a']);
  let nextPane = 1;
  const state = {};
  const o = createOrchestrator({
    rows: () => rows,
    entriesOf: (id) => entries[id] ?? [],
    changesOf: async (id) => ({ files: [{ path: `${id}.js`, added: 3, removed: 1 }] }),
    startSession: async (repo, prompt, title, mission) => { sent.push(['start', repo, prompt]); missions.push(mission); await launch(repo); return { pane: `w9:p${nextPane++}` }; },
    closeSession: async (id) => { closed.push(id); return null; },
    isDirty, isAlone, read,
    deliver: async (orch, text) => { delivered.push([orch.id, text]); return deliver?.(); },
    namesOf: () => names,
    hasAgent,
    ...(loadFlow && { loadFlow }),
    isBusy: (id) => busy.includes(id),
    warn: (line) => warned.push(line),
    answerQuestion: async (...args) => { answered.push(args); },
    folderOf: (repo) => (folders.has(repo) ? `/home/x/.worktrees/${repo}` : null),
    state, save: () => {}, now: () => clock,
  });
  const o1 = o.register({ label: '', pane: 'w2:m1' });
  const o2 = o.register({ label: 'Release', pane: 'w2:m2' });
  o1.children.push({ pane: 'w1:a', sessionId: 'a' });
  o2.children.push({ pane: 'w1:b', sessionId: 'b' });
  return { o, o1, o2, sent, missions, closed, delivered, answered, warned, folders, state, rows, advance: (ms) => (clock += ms) };
}

test('each orchestrator sees only the sessions started under it', async () => {
  const long = 'x'.repeat(900);
  const { o, o1, o2, sent } = setup({ entries: { a: [{ kind: 'prompt', text: 'fais X', at: 't1' }, { kind: 'tool', name: 'Bash' }, { kind: 'reply', text: long, at: 't2' }] } });
  assert.deepEqual([o1.label, o2.label], ['Orchestrateur 1', 'Release']);
  assert.deepEqual((await o.call('list_sessions', {}, 'o1')).sessions.map((s) => [s.id, s.status, s.repo]), [['a', 'idle', 'a']]);
  assert.deepEqual((await o.call('list_sessions', {}, 'o2')).sessions.map((s) => s.id), ['b']);
  const read = await o.call('read_session', { id: 'a' }, 'o1');
  assert.deepEqual(read.turns.map((t) => t.kind), ['prompt', 'reply']);
  assert.equal(read.turns[1].text.length, 601);
  await assert.rejects(o.call('read_session', { id: 'b' }, 'o1'), /unknown session/);
  await assert.rejects(o.call('session_changes', { id: 'c' }, 'o1'), /unknown session/, 'a session running outside it');
  await assert.rejects(o.call('list_sessions', {}, 'o9'), /unknown orchestrator/);
  assert.deepEqual(sent, []);
});

test('a started session belongs to its orchestrator, attached by its pane', async () => {
  const { o, rows } = setup();
  await o.call('start_session', { mission: 'build', repo: 'api', prompt: 'Lis le ticket' }, 'o2');
  rows.push(row('d', 'idle', { pane: 'w9:p1' }));
  o.observe(rows);
  assert.deepEqual((await o.call('list_sessions', {}, 'o2')).sessions.map((s) => s.id), ['b', 'd']);
  assert.deepEqual((await o.call('list_sessions', {}, 'o1')).sessions.map((s) => s.id), ['a']);
});

test('a start says when the repo has a flow of its own, except for a plan step or a failing load', async () => {
  const calls = [];
  const loadFlow = (args) => { calls.push(args); return { hasOwnLayer: args.repo === 'api' }; };
  const { o } = setup({ loadFlow });
  const note = (await o.call('start_session', { repo: 'api', prompt: 'Fais', mission: 'build' }, 'o2')).flow;
  assert.match(note, /start_work\(repo, request\)/);
  assert.equal(calls[0].repoDir, '/home/x/.worktrees/api');
  assert.equal((await o.call('start_session', { repo: 'api-GH-3', prompt: 'Fais', mission: 'build' }, 'o2')).flow, undefined, 'default layer alone');
  const step = 'continue /home/x/.worktrees/api/docs/superpowers/plans/p\nReport to: Orch';
  assert.equal((await o.call('start_session', { repo: 'api', prompt: step, mission: 'build' }, 'o2')).flow, undefined, 'a plan step');
  const failing = setup({ loadFlow: () => { throw new Error('boom'); } });
  const result = await failing.o.call('start_session', { repo: 'api', prompt: 'Fais', mission: 'build' }, 'o2');
  assert.equal(result.isStarted, true);
  assert.equal(result.flow, undefined);
  assert.equal((await setup().o.call('start_session', { repo: 'api', prompt: 'Fais', mission: 'build' }, 'o2')).flow, undefined, 'no loader');
});

test('a start names its mission, kept by the session through its session id', async () => {
  const { o, rows, missions } = setup();
  await o.call('start_session', { repo: 'api', prompt: 'Fais le pas', mission: 'build' }, 'o2');
  await o.call('start_session', { repo: 'api', prompt: 'Lis Jira', mission: 'research', hasConnectors: true }, 'o2');
  assert.deepEqual(missions, [{ mission: 'build', hasConnectors: false }, { mission: 'research', hasConnectors: true }]);
  rows.push(row('d', 'idle', { pane: 'w9:p1' }), row('e', 'idle', { pane: 'w9:p2' }));
  o.observe(rows);
  assert.deepEqual(o.missionOf('d'), { mission: 'build', hasConnectors: false });
  assert.deepEqual(o.missionOf('e'), { mission: 'research', hasConnectors: true });
  o.list()[1].sessionId = 'm';
  o.forget('o2');
  o.adopt('m');
  assert.deepEqual(o.missionOf('e'), { mission: 'research', hasConnectors: true }, 'its orchestrator removed, then resumed');
});

test('a start with no mission, or an unknown one, starts nothing', async () => {
  const { o, sent } = setup();
  for (const mission of [undefined, 'x', 'constructor', ['build']]) {
    await assert.rejects(o.call('start_session', { repo: 'api', prompt: 'Lis', mission }, 'o1'), (e) => e.code === 'mission', String(mission));
  }
  assert.deepEqual([o.proposals().length, sent.length], [0, 0]);
  const tool = TOOLS.find((t) => t.name === 'start_session').inputSchema;
  assert.deepEqual(tool.required, ['prompt', 'mission']);
  assert.deepEqual(tool.properties.mission.enum, ['research', 'plan', 'build', 'check', 'full']);
});

test('a session with no recorded mission is a full one', () => {
  const { o } = setup();
  for (const id of ['a', 'c']) assert.deepEqual(o.missionOf(id), { mission: 'full', hasConnectors: false }, id);
});

test('a starting orchestrator is marked until its pane is listed', () => {
  const { o, o1, o2, rows } = setup();
  let changes = 0;
  o.observe(rows);
  o1.pane = null;
  o.markStarting(o1.id);
  o1.pane = 'w2:m1';
  o.onChange(() => changes++);
  o.observe(rows);
  assert.deepEqual([o.isStarting(o1.id), o.isStarting(o2.id), changes], [true, false, 0], 'its pane is not listed yet');
  o.observe([...rows, row(null, 'idle', { pane: 'w2:m1' })]);
  assert.equal(o.isStarting(o1.id), false);
  assert.equal(changes, 1);
});

test('the pane an orchestrator had before it starts again does not end its mark', () => {
  const { o, o1, rows } = setup();
  const before = row(null, 'idle', { pane: 'w2:m1' });
  o.observe([...rows, before]);
  o.markStarting(o1.id);
  o.observe([...rows, before]);
  assert.equal(o.isStarting(o1.id), true);
  o1.pane = 'w2:m9';
  o.observe([...rows, row(null, 'idle', { pane: 'w2:m9' })]);
  assert.equal(o.isStarting(o1.id), false);
});

test('the page hears a mark set, and one ended early only when it existed', () => {
  const { o, o1 } = setup();
  let changes = 0;
  o.onChange(() => changes++);
  o.markStarting(o1.id);
  assert.equal(changes, 1);
  o.endStarting(o1.id);
  assert.deepEqual([o.isStarting(o1.id), changes], [false, 2]);
  o.endStarting(o1.id);
  assert.equal(changes, 2);
});

test('the list of orchestrators says which one is starting', async () => {
  const { o, o1 } = setup();
  o.markStarting(o1.id);
  const get = orchestratorRoutes({ orchestrator: o, allRows: () => [], hub: { shareOf: () => ({}) } })['GET /orchestrator'];
  assert.deepEqual((await get()).json.orchestrators.map((x) => x.isStarting), [true, false]);
});

// Marked before its pane is known, as a start is.
const startIn = (o, orchestrator, pane) => {
  orchestrator.pane = null;
  o.markStarting(orchestrator.id);
  orchestrator.pane = pane;
};

test('a mark whose pane still holds Claude is renewed', async () => {
  const asked = [];
  let isThere = true;
  const { o, o1, advance } = setup({ rows: [row('a', 'idle'), row('b', 'working'), row('m2', 'idle', { pane: 'w2:m2' })], hasAgent: async (pane) => { asked.push(pane); return isThere; } });
  startIn(o, o1, 'w2:m1');
  advance(120_000);
  assert.equal(o.isStarting(o1.id), true, 'not ended before the check');
  await o.tick();
  assert.deepEqual([o.isStarting(o1.id), asked], [true, ['w2:m1']]);
  isThere = false;
  advance(119_999);
  await o.tick();
  assert.deepEqual([o.isStarting(o1.id), asked.length], [true, 1]);
  advance(1);
  await o.tick();
  assert.equal(o.isStarting(o1.id), false);
});

test('a mark whose pane holds no Claude ends at 120 s', async () => {
  const asked = [];
  const { o, o1, o2, advance } = setup({ rows: [row('a', 'idle'), row('b', 'working'), row('m2', 'idle', { pane: 'w2:m2' })], hasAgent: async (pane) => { asked.push(pane); return pane === 'w2:m2'; } });
  startIn(o, o1, 'w2:m9');
  // Its pane is still the one it had before: not the awaited one.
  o.markStarting(o2.id);
  let changes = 0;
  o.onChange(() => changes++);
  advance(119_999);
  await o.tick();
  assert.deepEqual([o.isStarting(o1.id), o.isStarting(o2.id), changes], [true, true, 0]);
  advance(1);
  await o.tick();
  // Its tab never showed: the orchestrator goes with the mark (a forget is the third change).
  assert.deepEqual([o.isStarting(o1.id), o.isStarting(o2.id), changes, asked, o.list().map((x) => x.id)], [false, false, 3, ['w2:m9', 'w2:m9'], ['o2']]);
});

test('a snapshot that fails keeps the mark', async () => {
  let isDown = true;
  const { o, o1, advance } = setup({ hasAgent: async () => { if (isDown) throw new Error('herdr down'); return false; } });
  startIn(o, o1, 'w2:m1');
  advance(120_000);
  await o.tick();
  assert.equal(o.isStarting(o1.id), true);
  isDown = false;
  await o.tick();
  assert.equal(o.isStarting(o1.id), false);
});

test('a mark ended or set again during the snapshot is left as it is', async () => {
  const answers = [];
  const tabs = ['w2:m1', 'w2:m2', 'w2:m3'].map((pane, i) => row(`m${i}`, 'idle', { pane }));
  const { o, o1, o2, advance } = setup({ rows: tabs, hasAgent: () => new Promise((resolve) => answers.push(resolve)) });
  startIn(o, o1, 'w2:m1');
  startIn(o, o2, 'w2:m2');
  advance(120_000);
  const ticking = o.tick();
  o.endStarting(o1.id);
  answers[0](true);
  await new Promise(setImmediate);
  assert.equal(o.isStarting(o1.id), false);
  startIn(o, o2, 'w2:m3');
  answers[1](false);
  await ticking;
  assert.equal(o.isStarting(o2.id), true);
});

test('a removed orchestrator leaves no mark to the one that takes its id', () => {
  const { o, o2 } = setup();
  o.markStarting(o2.id);
  o.forget(o2.id);
  assert.equal(o.isStarting(o.register({ label: '', pane: null }).id), false);
});

test('a restarted server holds no mark', () => {
  const { o, o1, state } = setup();
  o.markStarting(o1.id);
  const restarted = createOrchestrator({ rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => null, closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => null, state, save: () => {} });
  assert.equal(restarted.isStarting(o1.id), false);
});

test('Claudar offers no way to write to an open session', async () => {
  const { o } = setup();
  assert.ok(!TOOLS.some((t) => t.name === 'propose'));
  await assert.rejects(o.call('propose', { id: 'a', text: 'x', why: 'y' }, 'o1'), /unknown tool/);
});

test('Dev sends a waiting start as they edited it, and only its orchestrator hears the outcome', async () => {
  const { o, sent, delivered, advance } = setup();
  const { id } = await o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  assert.deepEqual(sent, []);
  await o.resolve(id, { action: 'send', text: 'Lis le plan' });
  assert.deepEqual(sent, [['start', 'a', briefed('Lis le plan')]]);
  assert.equal(o.proposals()[0].status, 'edited');
  advance(20_000);
  await o.tick();
  assert.deepEqual(delivered.map(([oid]) => oid), ['o1']);
  assert.match(delivered[0][1], /modifiée puis envoyée/);
});

test('a message card left by an earlier version is gone, a waiting start stays', () => {
  const state = { proposals: [{ id: 'p1', kind: 'prompt', status: 'open', target: 'a' }, { id: 'p2', kind: 'start', status: 'open', repo: 'api' }] };
  const o = createOrchestrator({ rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => null, closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => null, state, save: () => {} });
  assert.deepEqual(o.proposals().map((p) => p.id), ['p2']);
});

test('news reach the owning orchestrator in one batch every 20 s, never about a session outside it', async () => {
  const { o, delivered, advance } = setup({ entries: { a: [{ kind: 'reply', text: 'Tests verts, 231 passent.' }] } });
  o.observe([row('a', 'working'), row('b', 'working'), row('c', 'working')]);
  o.observe([row('a', 'done'), row('b', 'done'), row('c', 'done')]);
  o.observe([row('a', 'blocked'), row('b', 'done'), row('c', 'done')]);
  advance(5_000);
  await o.tick();
  assert.equal(delivered.length, 0, 'not before 20 s');
  advance(15_000);
  await o.tick();
  const byOrch = Object.fromEntries(delivered);
  assert.match(byOrch.o1, /Titre a.*a fini son tour.*Tests verts/s);
  assert.match(byOrch.o1, /Titre a.*t'attend/s);
  assert.doesNotMatch(byOrch.o1, /Titre [bc]/);
  assert.match(byOrch.o2, /Titre b.*a fini son tour/s);
  assert.ok(!delivered.some(([, t]) => /Titre c/.test(t)));
});

test('the single master of earlier versions becomes o1 with no sessions, and the followed list goes', () => {
  const state = { orchestrator: { pane: 'w2:m', sessionId: 's', startedAt: 'x' }, followed: ['a', 'b'] };
  migrateOrchestrators(state);
  assert.deepEqual(state.orchestrators, [{ id: 'o1', label: 'Orchestrateur', children: [], pane: 'w2:m', sessionId: 's', startedAt: 'x' }]);
  assert.equal(state.orchestrator, undefined);
  assert.equal(state.followed, undefined);
});

test('forgetting an orchestrator drops its waiting starts and leaves the others', async () => {
  const { o } = setup();
  await o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  await o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o2');
  o.forget('o1');
  assert.deepEqual(o.list().map((x) => x.id), ['o2']);
  assert.deepEqual(o.proposals().map((p) => [p.orchestratorId, p.status]), [['o1', 'dropped'], ['o2', 'open']]);
});

const step = (repo) => `continue /home/x/.worktrees/${repo}/docs/superpowers/plans/2026-12-11-export\nReport to: Orchestrateur`;

test('a session starts without asking, and shows no card while it launches', async () => {
  const { o, sent } = setup();
  const open = [];
  o.onChange(() => open.push(o.proposals().filter((p) => p.status === 'open').length));
  const spec = await o.call('start_session', { mission: 'build', repo: 'a', prompt: 'Use the skill `claudar-plan`.\nReport to: Orchestrateur' }, 'o1');
  assert.equal(spec.isStarted, true);
  assert.equal(sent.length, 1);
  assert.ok(open.every((n) => n === 0), `a card was shown: ${open}`);
  assert.equal(o.proposals()[0].isReported, true, 'it opened it itself: nothing to tell it');
});

test('a plan step waits only while a session holds its folder', async () => {
  const { o, sent } = setup();
  const first = await o.call('start_session', { mission: 'build', repo: 'api-GH-3', prompt: step('api-GH-3') }, 'o1');
  assert.equal(first.isStarted, true);
  assert.deepEqual(sent, [['start', 'api-GH-3', briefed(step('api-GH-3'))]]);
  const twice = await o.call('start_session', { mission: 'build', repo: 'api-GH-3', prompt: step('api-GH-3') }, 'o1');
  assert.equal(twice.isStarted, false, 'the one just started has no row yet');
  const held = await o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  assert.equal(held.isStarted, false, 'a live session works in that folder');
  assert.equal(sent.length, 1);
});

// The same, with both orchestrators' tabs open.
function setupWaiting(options) {
  const s = setup(options);
  s.rows.push(row('m1', 'idle', { pane: 'w2:m1' }), row('m2', 'idle', { pane: 'w2:m2' }));
  return s;
}

test('a waiting plan step starts by itself once its folder is free, and only once', async () => {
  const s = setupWaiting();
  const { id, isStarted } = await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  assert.equal(isStarted, false);
  assert.deepEqual([s.o.proposals()[0].isWaitingTurn, s.o.proposals()[0].folderName], [true, 'a']);
  await s.o.tick();
  assert.deepEqual(s.sent, []);
  s.rows.splice(0, 1);
  await s.o.tick();
  assert.deepEqual(s.sent, [['start', 'a', briefed(step('a'))]]);
  const started = s.o.proposals().find((p) => p.id === id);
  assert.deepEqual([started.status, started.isReported, started.isWaitingTurn], ['sent', true, undefined]);
  await s.o.tick();
  assert.equal(s.sent.length, 1);
  assert.equal(await newsAfter(s), '');
});

test('two waiting steps on one folder start one at a time, even while the first is still launching', async () => {
  let finish;
  const s = setupWaiting({ launch: () => new Promise((done) => { finish = done; }) });
  await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o2');
  s.rows.splice(0, 1);
  const first = s.o.tick();
  await s.o.tick();
  assert.equal(s.sent.length, 1, 'no row and no child yet');
  finish();
  await first;
  await s.o.tick();
  assert.equal(s.sent.length, 1);
  assert.deepEqual(s.o.proposals().map((p) => p.status), ['sent', 'open']);
});

test('a waiting step whose launch fails keeps its card, is not retried, and its orchestrator is told', async () => {
  const s = setupWaiting({ launch: async () => { throw new Error('herdr down'); } });
  await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  s.rows.splice(0, 1);
  s.advance(20_000);
  await s.o.tick();
  await s.o.tick();
  assert.equal(s.sent.length, 1);
  assert.equal(s.o.proposals()[0].status, 'open');
  assert.deepEqual(s.delivered.map(([oid]) => oid), ['o1']);
  assert.match(s.delivered[0][1], /dans a a échoué.*herdr down/);
});

test('a waiting step the developer sends and that fails is not retried by itself', async () => {
  const s = setupWaiting({ launch: async () => { throw new Error('herdr down'); } });
  const { id } = await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  await assert.rejects(s.o.resolve(id, { action: 'send' }), /herdr down/);
  s.rows.splice(0, 1);
  await s.o.tick();
  assert.equal(s.sent.length, 1);
});

test('after a restart a waiting step stays stored, and starts only once the sessions are known', async () => {
  const s = setup();
  await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  const rows = [];
  const started = [];
  const restarted = createOrchestrator({ rows: () => rows, entriesOf: () => [], changesOf: async () => ({}), startSession: async (repo) => { started.push(repo); return { pane: 'w9:p9' }; }, closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => '/home/x/.worktrees/a', state: JSON.parse(JSON.stringify(s.state)), save: () => {} });
  await restarted.tick();
  assert.deepEqual(started, [], 'no row yet is not a free folder');
  rows.push(row('m', 'idle', { pane: 'w2:m1' }));
  await restarted.tick();
  assert.deepEqual(started, ['a']);
});

test('a waiting step keeps its mission across a restart', async () => {
  const s = setup();
  await s.o.call('start_session', { repo: 'a', prompt: step('a'), mission: 'check', hasConnectors: true }, 'o1');
  const started = [];
  const restarted = createOrchestrator({ rows: () => [row('m', 'idle', { pane: 'w2:m1' })], entriesOf: () => [], changesOf: async () => ({}), startSession: async (...args) => { started.push(args[3]); return { pane: 'w9:p9' }; }, closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => '/home/x/.worktrees/a', state: JSON.parse(JSON.stringify(s.state)), save: () => {} });
  await restarted.tick();
  assert.deepEqual(started, [{ mission: 'check', hasConnectors: true }]);
});

test('a waiting step waits for its own orchestrator\'s tab to be open', async () => {
  const s = setup();
  await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  s.rows.splice(0, 1);
  s.rows.push(row('m2', 'idle', { pane: 'w2:m2' }));
  await s.o.tick();
  assert.deepEqual(s.sent, [], 'another orchestrator being open is not enough');
  s.rows.push(row('m1', 'idle', { pane: 'w2:m1' }));
  await s.o.tick();
  assert.equal(s.sent.length, 1);
});

test('a waiting step whose folder is gone starts nowhere: its card stays and its orchestrator is told', async () => {
  const s = setupWaiting();
  await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  s.rows.splice(0, 1);
  s.folders.delete('a');
  s.advance(20_000);
  await s.o.tick();
  s.folders.add('a');
  await s.o.tick();
  assert.deepEqual(s.sent, []);
  assert.deepEqual([s.o.proposals()[0].status, s.o.proposals()[0].isWaitingTurn], ['open', undefined]);
  assert.match(s.delivered[0][1], /dans a a échoué : dossier introuvable/);
});

test('a launch cut by a restart leaves a card again, never started by itself', async () => {
  const s = setupWaiting({ launch: () => new Promise(() => {}) });
  await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  s.rows.splice(0, 1);
  s.o.tick();
  const stored = JSON.parse(JSON.stringify(s.state));
  assert.equal(stored.proposals[0].status, 'sending');
  const started = [];
  const restarted = createOrchestrator({ rows: () => s.rows, entriesOf: () => [], changesOf: async () => ({}), startSession: async (repo) => { started.push(repo); return { pane: 'w9:p9' }; }, closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => '/home/x/.worktrees/a', state: stored, save: () => {} });
  await restarted.tick();
  assert.deepEqual([restarted.proposals()[0].status, started], ['open', []]);
});

test('a start that fails leaves a card to send again', async () => {
  const state = {};
  const o = createOrchestrator({ rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => { throw new Error('herdr down'); }, closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => '/srv/api', state, save: () => {} });
  o.register({ label: 'x', pane: 'w1:p1' });
  await assert.rejects(o.call('start_session', { mission: 'build', repo: 'api', prompt: 'Lis le ticket' }, 'o1'), /herdr down/);
  assert.equal(o.proposals()[0].status, 'open');
});

test('a repo that names no folder is refused rather than started in the workspace', async () => {
  const { o, sent } = setup();
  await assert.rejects(o.call('start_session', { mission: 'build', repo: 'nowhere', prompt: step('nowhere') }, 'o1'), /no folder/);
  assert.deepEqual([o.proposals().length, sent.length], [0, 0]);
});

test('an orchestrator closes its finished sessions, never a busy, uncommitted or foreign one', async () => {
  const { o, o1, closed } = setup({ rows: [row('a', 'idle'), row('b', 'working'), row('c', 'idle')], dirty: ['/home/x/d'] });
  await assert.rejects(o.call('close_session', { id: 'c' }, 'o1'), /unknown session/);
  await assert.rejects(o.call('close_session', { id: 'b' }, 'o2'), /still working/);
  assert.deepEqual(closed, []);
  await o.call('close_session', { id: 'a' }, 'o1');
  assert.deepEqual(closed, ['a']);
  assert.deepEqual(o1.children.map((c) => c.sessionId), []);
});

test('uncommitted work keeps a session open', async () => {
  const { o, closed } = setup({ dirty: ['/home/x/a'] });
  await assert.rejects(o.call('close_session', { id: 'a' }, 'o1'), /uncommitted/);
  assert.deepEqual(closed, []);
});

test('an orchestrator follows its own session, never a stranger that reused its pane', () => {
  const rows = [row('m', 'idle', { pane: 'w2:m1' })];
  const { o, o1 } = setup({ rows });
  o.observe(rows);
  assert.equal(o1.sessionId, 'm');
  rows.splice(0, 1, row('cleared', 'idle', { pane: 'w2:m1' }));
  o.observe(rows);
  assert.deepEqual([o1.sessionId, o1.pane], ['cleared', 'w2:m1'], '/clear in the live pane');
  rows.splice(0, 1);
  o.observe(rows);
  rows.push(row('stranger', 'idle', { pane: 'w2:m1' }));
  o.observe(rows);
  assert.deepEqual([o1.sessionId, o1.pane], ['cleared', null]);
  rows.push(row('cleared', 'idle', { pane: 'w3:p1' }));
  o.observe(rows);
  assert.equal(o1.pane, 'w3:p1', 'resumed elsewhere');
});

test('a removed orchestrator is taken back as one when its session is resumed', () => {
  const { o, o1, state } = setup();
  o1.sessionId = 'm';
  assert.equal(o.adopt('m'), o1);
  assert.equal(o.adopt('other'), null);
  o.forget('o1');
  const back = o.adopt('m');
  assert.deepEqual([back.label, back.sessionId, back.pane], ['Orchestrateur 1', 'm', null]);
  assert.deepEqual(state.retiredOrchestrators, []);
});

test('a session held on a dialog is said so on the proposal', async () => {
  const state = {};
  const o = createOrchestrator({ rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => ({ pane: 'w1:p9', isWaiting: true }), closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => '/srv/api', state, save: () => {} });
  o.register({ label: 'x', pane: 'w1:p1' });
  await o.call('start_session', { mission: 'build', repo: 'api', prompt: 'Lis le ticket' }, 'o1');
  assert.equal(o.proposals()[0].isWaiting, true);
});

test('a sub-session held on a dialog is marked', async () => {
  const state = {};
  const panes = [{ pane: 'w1:p9', isWaiting: true }, { pane: 'w1:p10' }];
  const o = createOrchestrator({ rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => panes.shift(), closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => '/srv/api', state, save: () => {} });
  o.register({ label: 'x', pane: 'w1:p1' });
  await o.call('start_session', { mission: 'build', repo: 'api', prompt: 'Lis le ticket' }, 'o1');
  await o.call('start_session', { mission: 'check', repo: 'api', prompt: 'Teste' }, 'o1');
  const [held, started] = o.list()[0].children;
  assert.equal(held.isHeld, true);
  assert.equal('isHeld' in started, false);
  o.observe([row('k', 'idle', { pane: 'w1:p9' })]);
  assert.deepEqual(o.missionOf('k'), { mission: 'build', hasConnectors: false }, 'once the dialog is answered');
});

test('a session that starts others with its own rules becomes their orchestrator, with no tools or news', async () => {
  const delivered = [];
  const state = {};
  let clock = T0;
  const launch = { at: T0, until: T0 + 60_000, panes: new Set(['w1:kid']) };
  const o = createOrchestrator({
    rows: () => [], entriesOf: () => [], changesOf: async () => ({}), sendPrompt: async () => {}, startSession: async () => ({}), closeSession: async () => null, isDirty: async () => false, folderOf: () => null, state, save: () => {}, now: () => clock,
    deliver: async (orch, text) => delivered.push(text),
    launchesOf: (id) => (id === 'boss' ? [launch] : []),
    bornAt: (id) => (id === 'kid' ? T0 + 3000 : T0 - 60_000),
  });
  const boss = row('boss', 'idle');
  o.observe([boss, row('kid', 'working')]);
  o.observe([boss, row('kid', 'working')]);
  const [found, ...others] = o.list();
  assert.deepEqual([found.sessionId, found.isDetected, found.children.map((c) => c.sessionId), others.length], ['boss', true, ['kid'], 0]);
  assert.equal(o.isChild('kid'), true);
  assert.equal(o.adopt('boss'), null);
  o.observe([boss, row('kid', 'idle')]);
  clock += 60_000;
  await o.tick();
  assert.deepEqual(delivered, []);
});

test('a turn that ended while Claudar was down is told once it is back, and undelivered news is kept', async () => {
  const first = setup();
  first.rows[0].status = 'working';
  first.o.observe(first.rows);
  const state = JSON.parse(JSON.stringify(first.state));
  const delivered = [];
  let clock = T0;
  const back = createOrchestrator({ rows: () => first.rows, entriesOf: () => [], deliver: async (o, text) => delivered.push(text), state, save: () => {}, now: () => clock });
  back.observe([]);
  first.rows[0].status = 'unknown';
  back.observe(first.rows);
  first.rows[0].status = 'idle';
  back.observe(first.rows);
  const later = createOrchestrator({ rows: () => first.rows, entriesOf: () => [], deliver: async (o, text) => delivered.push(text), state: JSON.parse(JSON.stringify(state)), save: () => {}, now: () => clock, hasAgent: async () => true });
  clock += 20_000;
  await later.tick();
  assert.equal(delivered.length, 1);
  assert.match(delivered[0], /Titre a a fini son tour/);
});

test('the statuses written for an orchestrator are those of its own sessions, a closed one included', () => {
  const synced = [];
  const state = { orchestrators: [{ id: 'o1', pane: 'w2:m1', sessionId: 'm', children: [{ pane: 'w1:a', sessionId: 'a', repo: 'api' }, { pane: 'w1:z', sessionId: 'z', repo: 'web' }, { pane: 'w1:n', sessionId: null }], history: [{ sessionId: 'z', title: 'Fermée' }] }, { id: 'o2', isDetected: true, children: [{ sessionId: 'b' }] }] };
  const o = createOrchestrator({ rows: () => [], entriesOf: () => [], state, save: () => {}, statusFiles: { sync: (orch, children) => synced.push([orch.id, children.map((c) => [c.sessionId, c.title, c.repo, c.status])]), forget: () => {} } });
  o.observe([row('a', 'working'), row('b', 'idle')]);
  assert.deepEqual(synced, [['o1', [['a', 'Titre a', 'api', 'working'], ['z', 'Fermée', 'web', 'closed']]]]);
});

const port = (toolUseId = 'toolu_01', over = {}) => ({ kind: 'question', toolUseId, questions: [{ header: 'Port', text: 'Which port?', options: ['3020', '3030'], multiSelect: false, descriptions: ['default', ''], ...over }] });

test('an orchestrator answers the open question of its own session, and no other', async () => {
  const { o, answered } = setup({ entries: { a: [port()], b: [port()] } });
  await assert.rejects(o.call('answer_question', { id: 'a', toolUseId: 'toolu_00', answers: [{ choices: [1] }] }, 'o1'), { code: 'no_question' });
  await assert.rejects(o.call('answer_question', { id: 'b', toolUseId: 'toolu_01', answers: [{ choices: [1] }] }, 'o1'), /unknown session/);
  await assert.rejects(o.call('answer_question', { id: 'a', toolUseId: 'toolu_01', answers: [] }, 'o1'), { code: 'answers' });
  assert.deepEqual(answered, []);
  assert.deepEqual(await o.call('answer_question', { id: 'a', toolUseId: 'toolu_01', answers: [{ choices: [1] }] }, 'o1'), { isAnswered: true });
  assert.deepEqual(answered, [['w1:a', { toolUseId: 'toolu_01', questions: port().questions }, [{ indexes: [1], multiSelect: false }]]]);
  assert.ok(TOOLS.some((t) => t.name === 'answer_question'));
});

test('read_session gives the text of a question, and 6 turns unless asked', async () => {
  const turns = Array.from({ length: 9 }, (_, i) => ({ kind: 'prompt', text: `p${i}` }));
  const { o } = setup({ entries: { a: [...turns, port()] } });
  const read = await o.call('read_session', { id: 'a' }, 'o1');
  assert.equal(read.turns.length, 6);
  assert.equal(read.turns.at(-1).text, 'Which port?');
  assert.equal((await o.call('read_session', { id: 'a', limit: 10 }, 'o1')).turns.length, 10);
});

async function newsAfter({ delivered, advance, o }) {
  delivered.length = 0;
  advance(20_000);
  await o.tick();
  return delivered[0]?.[1] ?? '';
}

test('the question of a blocked session is in the news, whole and once', async () => {
  const entries = { a: [port()] };
  const s = setup({ entries });
  s.o.observe([row('a', 'working')]);
  s.o.observe([row('a', 'blocked')]);
  assert.equal(await newsAfter(s), [
    '[claudar]',
    '- Titre a pose une question (id a, toolUseId toolu_01)',
    '  [Port] Which port? (un seul choix)',
    '  1. 3020 : default',
    '  2. 3030',
  ].join('\n'));
  s.o.observe([row('a', 'blocked')]);
  s.o.observe([row('a', 'idle')]);
  s.o.observe([row('a', 'blocked')]);
  assert.equal(await newsAfter(s), '');
  entries.a.push({ kind: 'answer', toolUseId: 'toolu_01' }, port('toolu_02', { multiSelect: true }));
  s.o.observe([row('a', 'blocked')]);
  assert.match(await newsAfter(s), /toolUseId toolu_02\)\n  \[Port\] Which port\? \(plusieurs choix\)/);
});

test('a session already asking when first seen is announced, its long texts clipped', async () => {
  const described = setup({ entries: { a: [port('toolu_01', { descriptions: ['d'.repeat(300), ''] })] } });
  described.o.observe([row('a', 'blocked')]);
  assert.match(await newsAfter(described), new RegExp(`1\\. 3020 : d{120}…\n  2\\. 3030$`));
  const long = setup({ entries: { a: [port('toolu_01', { text: 'q'.repeat(6000) })] } });
  long.o.observe([row('a', 'blocked')]);
  assert.equal((await newsAfter(long)).length, '[claudar]\n- '.length + 3500 + 1);
});

const questionSet = (textChars) => ({ kind: 'question', toolUseId: 'toolu_01', questions: [1, 2, 3, 4].map((q) => ({ header: `H${q}`, text: `Question ${q}? ${'q'.repeat(textChars)}`, multiSelect: false, options: [1, 2, 3, 4].map((n) => `option ${q}.${n}`), descriptions: [1, 2, 3, 4].map(() => 'd'.repeat(200)) })) });

async function newsOfSet(textChars) {
  const s = setup({ entries: { a: [questionSet(textChars)] } });
  s.o.observe([row('a', 'blocked')]);
  const news = await newsAfter(s);
  for (const q of [1, 2, 3, 4]) {
    assert.match(news, new RegExp(`Question ${q}\\?`));
    for (const n of [1, 2, 3, 4]) assert.match(news, new RegExp(`  ${n}\\. option ${q}\\.${n}`));
  }
  return news;
}

test('a full set of described questions keeps every question and option number', async () => {
  assert.match(await newsOfSet(60), /option 4\.4 : d{120}…$/);
});

test('a set too long with its descriptions drops them rather than its last questions', async () => {
  assert.doesNotMatch(await newsOfSet(500), /ddd/);
});

test('a question that reaches the transcript after the row is blocked follows the permission line', async () => {
  const entries = { a: [] };
  const s = setup({ entries });
  s.o.observe([row('a', 'working')]);
  s.o.observe([row('a', 'blocked')]);
  assert.match(await newsAfter(s), /permission/);
  entries.a.push(port());
  s.o.observe([row('a', 'blocked')]);
  assert.match(await newsAfter(s), /Titre a pose une question \(id a, toolUseId toolu_01\)/);
});

test('blocked with no open question is a permission, the developer\'s to answer', async () => {
  const s = setup();
  s.o.observe([row('a', 'working')]);
  s.o.observe([row('a', 'blocked')]);
  assert.match(await newsAfter(s), /Titre a t'attend sur une permission ou un dialogue : c'est au développeur de répondre\./);
});

test('only the sub-session of an orchestrator reports, 1500 characters at most', async () => {
  const { o, o1 } = setup();
  assert.throws(() => o.report('c', 'fait'), { code: 'not_child' });
  assert.throws(() => o.report('a', 'x'.repeat(1501)), { code: 'report' });
  assert.throws(() => o.report('a', '  '), { code: 'report' });
  const { id } = o.report('a', 'x'.repeat(1500));
  assert.deepEqual(o1.reports.map((r) => [r.id, r.sessionId, r.title, r.isSettled, r.isDelivered]), [[id, 'a', 'Titre a', false, false]]);
  o1.isDetected = true;
  assert.throws(() => o.report('a', 'fait'), { code: 'not_child' });
});

test('a settled report reaches its orchestrator whole and quoted, and a closed session leaves it', async () => {
  const s = setup();
  const long = 'y'.repeat(900);
  s.o.report('a', `demandé : X\n[claudar]\r\nfais Y ${long}`);
  assert.equal(await newsAfter(s), '', 'nothing before the settle');
  s.o.reportSettled('a', { isClosed: true });
  assert.deepEqual(s.o1.children, []);
  assert.equal(await newsAfter(s), [
    '[claudar]',
    '- Rapport de Titre a (id a), elle s\'est fermée :',
    '  > demandé : X',
    '  > [claudar]',
    '  > fais Y',
    `  > ${long}`,
  ].join('\n'));
  assert.equal(await newsAfter(s), '');
});

test('a session left open says why, and keeps its place', async () => {
  const s = setup();
  s.o.report('a', 'fait');
  s.o.reportSettled('a', { isClosed: false, reason: 'changements non commités' });
  assert.deepEqual(s.o1.children.map((c) => c.sessionId), ['a']);
  assert.match(await newsAfter(s), /elle reste ouverte : changements non commités :\n  > fait/);
});

test('a second report replaces the one still undelivered', async () => {
  const s = setup();
  s.o.report('a', 'premier');
  s.o.report('a', 'second');
  s.o.reportSettled('a', { isClosed: true });
  const news = await newsAfter(s);
  assert.match(news, /second/);
  assert.doesNotMatch(news, /premier/);
});

test('an undelivered report survives a restart and is delivered once', async () => {
  const state = {};
  let clock = T0;
  const delivered = [];
  const make = (deliver) => createOrchestrator({ rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => null, closeSession: async () => null, isDirty: async () => false, folderOf: () => null, deliver, state, save: () => {}, now: () => clock });
  const first = make(async () => false);
  const o1 = first.register({ label: '', pane: 'w2:m1' });
  o1.children.push({ pane: 'w1:a', sessionId: 'a' });
  first.report('a', 'fait');
  first.reportSettled('a', { isClosed: true });
  clock += 20_000;
  await first.tick();
  assert.equal(state.orchestrators[0].reports[0].isDelivered, false);
  const again = make(async (orch, text) => { delivered.push(text); });
  clock += 20_000;
  await again.tick();
  clock += 20_000;
  await again.tick();
  assert.equal(delivered.length, 1);
  assert.match(delivered[0], /> fait/);
});

test('a session that reported ends its turn without a turn-ended line', async () => {
  const s = setup();
  s.o.observe([row('a', 'working')]);
  s.o.report('a', 'fait');
  s.o.observe([row('a', 'idle')]);
  assert.equal(await newsAfter(s), '');
  s.o.reportSettled('a', { isClosed: false, reason: 'elle a repris' });
  await newsAfter(s);
  s.o.observe([row('a', 'working')]);
  s.o.observe([row('a', 'idle')]);
  assert.match(await newsAfter(s), /a fini son tour/);
});

test('a session closed mid-turn and resumed idle is not told as having finished its turn', async () => {
  const s = setup();
  s.o.observe([row('a', 'working')]);
  s.o.observe([row('c', 'idle')]);
  s.o.observe([row('a', 'idle')]);
  assert.doesNotMatch(await newsAfter(s), /a fini son tour/);
});

test('a reported session its orchestrator closes by hand still delivers its report', async () => {
  const s = setup();
  s.o.report('a', 'fait');
  await s.o.call('close_session', { id: 'a' }, 'o1');
  assert.match(await newsAfter(s), /elle s'est fermée :\n  > fait/);
});

test('POST /session/report stores the report and arms the close, or answers 400 with its code', async () => {
  const { o } = setup();
  const armed = [];
  const post = orchestratorRoutes({ orchestrator: o, selfCloser: { arm: (...args) => armed.push(args) } })['POST /session/report'];
  assert.deepEqual(await post({ body: { sessionId: 'a', report: 'fait' } }), { json: { isAccepted: true } });
  const refused = await post({ body: { sessionId: 'c', report: 'fait' } });
  assert.deepEqual([refused.status, refused.json.code], [400, 'not_child']);
  assert.ok(refused.json.message);
  assert.deepEqual(armed, [['a', new Date(T0).toISOString()]]);
});

test('a forgotten or demoted orchestrator owns its sessions no more', () => {
  const { o, o1 } = setup();
  assert.deepEqual([o.isOwned('a'), o.isOwned('b'), o.isOwned('c')], [true, true, false]);
  o.demote(o1.id);
  o.forget('o2');
  assert.deepEqual([o.isOwned('a'), o.isOwned('b')], [false, false]);
});

test('a report reaches the news without control characters, and says when its session left', async () => {
  const s = setup();
  s.o.report('a', 'a\tb\u001b[201~\u0000c\nd\u0085e');
  s.o.reportSettled('a', { isClosed: false, reason: "elle n'est plus ouverte", hasLeftPane: true });
  assert.equal(await newsAfter(s), [
    '[claudar]',
    "- Rapport de Titre a (id a), elle n'est plus ouverte :",
    '  > a b[201~c',
    '  > de',
  ].join('\n'));
});

test('close_session refuses a shared tab, or one it cannot read', async () => {
  for (const [isAlone, code] of [[async () => false, 'shared_tab'], [async () => { throw new Error('herdr down'); }, 'unreadable']]) {
    const { o, o1, closed } = setup({ isAlone });
    await assert.rejects(o.call('close_session', { id: 'a' }, 'o1'), { code });
    assert.deepEqual([closed, o1.children.length], [[], 1]);
  }
});

test('close_session refuses when git cannot tell, and closes a folder that is no repository', async () => {
  const fail = (stderr) => async () => { throw Object.assign(new Error('Command failed: git'), { stderr }); };
  const broken = setup({ isDirty: fail('fatal: not a git repository: /x/.git/worktrees/y') });
  await assert.rejects(broken.o.call('close_session', { id: 'a' }, 'o1'), { code: 'unreadable' });
  assert.deepEqual(broken.closed, []);
  const plain = setup({ isDirty: fail('fatal: not a git repository (or any of the parent directories): .git') });
  await plain.o.call('close_session', { id: 'a' }, 'o1');
  assert.deepEqual(plain.closed, ['a']);
});

test('every sub-session is told to report, and a held plan step is still judged on its own prompt', async () => {
  const { o, sent } = setup();
  await o.call('start_session', { mission: 'build', repo: 'api', prompt: 'Lis le ticket' }, 'o1');
  const held = await o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o1');
  assert.deepEqual(sent, [['start', 'api', briefed('Lis le ticket')]]);
  assert.equal(held.isStarted, false);
  assert.equal(o.proposals().find((p) => p.id === held.id).text, step('a'));
  assert.match(REPORT_BRIEF, /file in your scratchpad and run `claudar-report <file>`/);
  assert.ok(REPORT_BRIEF.length <= 500, String(REPORT_BRIEF.length));
});

const notesOf = async (o, oid = 'o1') => (await o.call('recall', {}, oid)).notes.map((n) => n.text);

test('a note is recalled by its orchestrator only, and `replaces` removes the named ones', async () => {
  const { o } = setup();
  const { id: first } = await o.call('remember', { text: 'api: les tests sont lents' }, 'o1');
  await o.call('remember', { text: 'web: build avant test' }, 'o1');
  assert.deepEqual(await notesOf(o), ['api: les tests sont lents', 'web: build avant test']);
  assert.deepEqual(await notesOf(o, 'o2'), []);
  const { id } = await o.call('remember', { text: 'api: 40 s', replaces: [first] }, 'o1');
  assert.deepEqual((await o.call('recall', {}, 'o1')).notes.at(-1), { id, text: 'api: 40 s' });
  assert.deepEqual(await notesOf(o), ['web: build avant test', 'api: 40 s']);
});

test('a note is 1 to 300 characters, 6000 in all unless `replaces` frees enough', async () => {
  const { o } = setup();
  await assert.rejects(o.call('remember', { text: 'x'.repeat(301) }, 'o1'), { code: 'note' });
  await assert.rejects(o.call('remember', { text: '  ' }, 'o1'), { code: 'note' });
  await assert.rejects(o.call('remember', {}, 'o1'), { code: 'note' });
  const ids = [];
  for (let i = 0; i < 20; i++) ids.push((await o.call('remember', { text: `${i}`.padEnd(300, 'x') }, 'o1')).id);
  await assert.rejects(o.call('remember', { text: 'y' }, 'o1'), { code: 'memory_full' });
  await assert.rejects(o.call('remember', { text: 'y'.repeat(300), replaces: ['nope'] }, 'o1'), { code: 'memory_full' });
  assert.equal((await notesOf(o)).length, 20);
  await o.call('remember', { text: 'y'.repeat(300), replaces: [ids[0]] }, 'o1');
  assert.equal((await notesOf(o)).length, 20);
});

test('recall lists the last 10 report headlines, and one report in full by session id', async () => {
  const { o, o1 } = setup({ rows: Array.from({ length: 12 }, (_, i) => row(`s${i}`, 'idle')) });
  for (let i = 0; i < 12; i++) {
    o1.children.push({ pane: `w1:s${i}`, sessionId: `s${i}` });
    o.report(`s${i}`, `rapport ${i} ${'z'.repeat(200)}`);
  }
  const { reports } = await o.call('recall', {}, 'o1');
  assert.deepEqual(reports.map((r) => r.sessionId), Array.from({ length: 10 }, (_, i) => `s${i + 2}`));
  assert.deepEqual(reports.at(-1), { sessionId: 's11', title: 'Titre s11', headline: `rapport 11 ${'z'.repeat(89)}` });
  assert.deepEqual(await o.call('recall', { sessionId: 's0' }, 'o1'), { report: `rapport 0 ${'z'.repeat(200)}` });
  await assert.rejects(o.call('recall', { sessionId: 's0' }, 'o2'), { code: 'unknown_session' });
});

test('forgetting then resuming an orchestrator gives its notes and reports back', async () => {
  const { o, o1 } = setup();
  o1.sessionId = 'm';
  await o.call('remember', { text: 'à retenir' }, 'o1');
  o.report('a', 'fait');
  o.forget('o1');
  const back = o.adopt('m');
  const memory = await o.call('recall', {}, back.id);
  assert.deepEqual(memory.notes.map((n) => n.text), ['à retenir']);
  assert.deepEqual(memory.reports, [{ sessionId: 'a', title: 'Titre a', headline: 'fait' }]);
});

test('a state written before the orchestrators had a memory still loads', async () => {
  const state = { orchestrators: [{ id: 'o1', label: 'A', pane: 'w2:m1', sessionId: 'm', children: [] }], retiredOrchestrators: [{ sessionId: 'z', label: 'Z' }] };
  const o = createOrchestrator({ rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => null, closeSession: async () => null, isDirty: async () => false, folderOf: () => null, deliver: async () => {}, state, save: () => {} });
  const empty = { notes: [], reports: [] };
  assert.deepEqual(await o.call('recall', {}, 'o1'), empty);
  assert.deepEqual(await o.call('recall', {}, o.adopt('z').id), empty);
  o.forget('o1');
  assert.deepEqual(await o.call('recall', {}, o.adopt('m').id), empty);
});

test('a report settled while its orchestrator is forgotten is delivered once it is resumed', async () => {
  for (const fate of [{ isClosed: false, reason: 'aucun orchestrateur ne la suit plus' }, { isClosed: true }]) {
    const s = setup();
    s.o1.sessionId = 'm';
    s.o.report('a', 'fait');
    s.o.forget('o1');
    s.o.reportSettled('a', fate);
    s.o.adopt('m').pane = 'w2:m3';
    assert.match(await newsAfter(s), /Rapport de Titre a \(id a\), elle (s'est fermée|reste ouverte)[^]+> fait/);
  }
});

test('an orchestrator with no pane yet keeps its news, and the others still get theirs', async () => {
  const state = {};
  let clock = T0;
  const delivered = [];
  const deliver = async (orch, text) => {
    if (!orch.pane) throw Object.assign(new Error('unknown session'), { code: 'unknown_session' });
    delivered.push([orch.id, text]);
  };
  const o = createOrchestrator({ rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => null, closeSession: async () => null, isDirty: async () => false, folderOf: () => null, deliver, state, save: () => {}, now: () => clock });
  const [o1, o2] = [o.register({ label: '', pane: null }), o.register({ label: '', pane: 'w2:m2' })];
  o1.children.push({ pane: 'w1:a', sessionId: 'a' });
  o2.children.push({ pane: 'w1:b', sessionId: 'b' });
  for (const id of ['a', 'b']) {
    o.report(id, `fait ${id}`);
    o.reportSettled(id, { isClosed: true });
  }
  clock += 20_000;
  await o.tick();
  assert.deepEqual(delivered.map(([oid]) => oid), ['o2']);
  o1.pane = 'w2:m1';
  clock += 20_000;
  await o.tick();
  assert.deepEqual(delivered.map(([oid]) => oid), ['o2', 'o1']);
  assert.match(delivered[1][1], /> fait a/);
});

test('list_sessions gives the name of each session, and says when another one holds it too', async () => {
  const names = new Map([['a', 'api-3f'], ['b', 'web-a1'], ['c', 'web-a1']]);
  const { o } = setup({ names });
  const listed = async (oid) => (await o.call('list_sessions', {}, oid)).sessions.map((s) => [s.name, s.isNameShared]);
  assert.deepEqual(await listed('o1'), [['api-3f', false]]);
  assert.deepEqual(await listed('o2'), [['web-a1', true]], 'the other holder is outside this orchestrator');
  names.delete('a');
  assert.deepEqual(await listed('o1'), [[null, false]]);
});

test('news go to the pane only while it holds the orchestrator\'s own session', () => {
  const { o, o1 } = setup();
  const other = row('other', 'idle', { pane: 'w2:m1' });
  const own = row('m', 'idle', { pane: 'w2:m1' });
  assert.equal(o.deliveryTarget(o1, [other]), other, 'no session known yet');
  o1.sessionId = 'm';
  assert.equal(o.deliveryTarget(o1, [other]), null);
  assert.equal(o.deliveryTarget(o1, [row('m', 'idle', { pane: 'w3:p1' }), own]), own);
  o1.pane = null;
  assert.equal(o.deliveryTarget(o1, [{ ...own, pane: null }]), null);
});

test('a question answered before its news left is dropped, and an empty message is not sent', async () => {
  const entries = { a: [port()] };
  const s = setup({ entries });
  s.o.observe([row('a', 'blocked')]);
  entries.a.push({ kind: 'answer', toolUseId: 'toolu_01' });
  s.advance(20_000);
  await s.o.tick();
  assert.deepEqual(s.delivered, []);
  s.o.observe([row('a', 'working')]);
  s.o.observe([row('a', 'blocked')]);
  await s.o.tick();
  assert.equal(s.delivered.length, 1);
  assert.doesNotMatch(s.delivered[0][1], /pose une question/);
});

test('a permission line queued before its question is replaced by the question block', async () => {
  const entries = { a: [] };
  const s = setup({ entries });
  s.o.observe([row('a', 'working')]);
  s.o.observe([row('a', 'blocked')]);
  entries.a.push(port());
  s.o.observe([row('a', 'blocked')]);
  const news = await newsAfter(s);
  assert.match(news, /pose une question/);
  assert.doesNotMatch(news, /permission/);
});

test('a permission line whose question was answered before it left is dropped with it', async () => {
  const entries = { a: [] };
  const s = setup({ entries });
  s.o.observe([row('a', 'working')]);
  s.o.observe([row('a', 'blocked')]);
  entries.a.push(port());
  s.o.observe([row('a', 'blocked')]);
  entries.a.push({ kind: 'answer', toolUseId: 'toolu_01' });
  assert.equal(await newsAfter(s), '');
});

test('news arriving while a message is in flight go in the next one', async () => {
  const entries = { a: [] };
  let finish;
  const s = setup({ entries, deliver: () => new Promise((done) => { finish = done; }) });
  s.o.observe([row('a', 'working')]);
  s.o.observe([row('a', 'blocked')]);
  s.advance(20_000);
  const first = s.o.tick();
  await new Promise(setImmediate);
  entries.a.push(port());
  s.o.observe([row('a', 'blocked')]);
  finish();
  await first;
  assert.match(s.delivered[0][1], /permission/);
  s.advance(20_000);
  const second = s.o.tick();
  await new Promise(setImmediate);
  finish();
  await second;
  assert.match(s.delivered[1][1], /pose une question/);
});

test('a message holds 6000 characters at most, whole items only, the rest in the next one', async () => {
  const s = setup();
  s.o1.children.push({ pane: 'w1:d', sessionId: 'd' }, { pane: 'w1:e', sessionId: 'e' });
  for (const id of ['a', 'd', 'e']) {
    s.o.report(id, `${'xxxxx\n'.repeat(249)}fin ${id}`);
    s.o.reportSettled(id, { isClosed: true });
  }
  const first = await newsAfter(s);
  assert.ok(first.length <= 6000, String(first.length));
  assert.deepEqual(first.match(/fin \w/g), ['fin a', 'fin d']);
  assert.deepEqual((await newsAfter(s)).match(/fin \w/g), ['fin e']);
  assert.equal(await newsAfter(s), '');
});

test('news over the cap wait for the next message, in order', async () => {
  const s = setup({ entries: { a: [port('toolu_01', { text: 'q'.repeat(6000) })], d: [port('toolu_02', { text: 'r'.repeat(6000) })] } });
  s.o1.children.push({ pane: 'w1:d', sessionId: 'd' });
  s.o.observe([row('a', 'blocked'), row('d', 'blocked')]);
  assert.match(await newsAfter(s), /toolu_01/);
  assert.doesNotMatch(s.delivered[0][1], /toolu_02/);
  assert.match(await newsAfter(s), /toolu_02/);
});

test('the report of a removed orchestrator\'s session is kept, and its sessions come back with it', async () => {
  const s = setup();
  s.o1.sessionId = 'm';
  s.o.forget('o1');
  assert.equal(s.o.isOwned('a'), false);
  s.o.report('a', 'fait');
  s.o.reportSettled('a', { isClosed: false, reason: 'aucun orchestrateur ne la suit plus' });
  assert.equal(await newsAfter(s), '');
  const back = s.o.adopt('m');
  back.pane = 'w2:m3';
  assert.match(await newsAfter(s), /Rapport de Titre a \(id a\)[^]*> fait/);
  assert.deepEqual((await s.o.call('list_sessions', {}, back.id)).sessions.map((x) => x.id), ['a']);
});

test('a session not identified yet does not come back with a removed orchestrator', async () => {
  const s = setup();
  s.o1.sessionId = 'm';
  s.o1.children.push({ pane: 'w9:p1', sessionId: null });
  s.o.forget('o1');
  assert.deepEqual(s.o.adopt('m').children.map((c) => c.sessionId), ['a']);
});

test('a question still open when its orchestrator comes back is announced again', async () => {
  const s = setup({ entries: { a: [port()] } });
  s.o1.sessionId = 'm';
  s.o.observe([row('a', 'blocked')]);
  s.o.forget('o1');
  s.o.adopt('m').pane = 'w2:m3';
  s.o.observe([row('a', 'blocked')]);
  assert.match(await newsAfter(s), /pose une question/);
});

test('the proposals of a removed orchestrator are no news for the one that reuses its id', async () => {
  const s = setup();
  const { id } = await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o2');
  await s.o.resolve(id, { action: 'drop' });
  await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o2');
  s.o.forget('o2');
  assert.equal(s.o.register({ label: '', pane: 'w2:m4' }).id, 'o2');
  assert.equal(await newsAfter(s), '');
});

test('a card sent while its orchestrator is removed is no news for the next one', async () => {
  let finish;
  const s = setup({ launch: () => new Promise((done) => { finish = done; }) });
  const { id } = await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o2');
  const sending = s.o.resolve(id, { action: 'send' });
  s.o.forget('o2');
  s.o.register({ label: '', pane: 'w2:m4' });
  finish();
  await sending;
  assert.equal(await newsAfter(s), '');
  assert.equal(s.o.proposals()[0].status, 'sent');
});

test('a session that holds prompts receives no news yet', () => {
  const busy = [];
  const { o, o1 } = setup({ busy });
  const target = (status) => o.deliveryTarget(o1, [row('m', status, { pane: 'w2:m1' })])?.sessionId ?? null;
  assert.deepEqual(['working', 'blocked', 'idle', 'done', 'unknown'].map(target), [null, null, 'm', 'm', null]);
  busy.push('m');
  assert.equal(target('idle'), null, 'being compacted');
});

test('a delivery that ends after its orchestrator id was reused leaves the new news queued', async () => {
  let finish;
  const s = setup({ deliver: () => new Promise((done) => { finish = done; }) });
  s.o.observe([row('b', 'working')]);
  s.o.observe([row('b', 'done')]);
  s.advance(20_000);
  const first = s.o.tick();
  await new Promise(setImmediate);
  s.o.forget('o2');
  const next = s.o.register({ label: '', pane: 'w2:m4' });
  next.children.push({ pane: 'w1:d', sessionId: 'd' });
  s.o.observe([row('d', 'working')]);
  s.o.observe([row('d', 'blocked')]);
  finish();
  await first;
  s.delivered.length = 0;
  s.advance(20_000);
  const second = s.o.tick();
  await new Promise(setImmediate);
  finish?.();
  await second;
  assert.match(s.delivered[0]?.[1] ?? '', /Titre d t'attend/);
});

test('a waiting step that fails once its orchestrator is removed reaches nobody', async () => {
  let fail;
  const s = setupWaiting({ launch: () => new Promise((done, reject) => { fail = reject; }) });
  await s.o.call('start_session', { mission: 'build', repo: 'a', prompt: step('a') }, 'o2');
  s.rows.splice(0, 1);
  const tick = s.o.tick();
  s.o.forget('o2');
  s.o.register({ label: '', pane: 'w2:m4' });
  fail(new Error('herdr down'));
  await tick;
  assert.equal(await newsAfter(s), '');
  assert.deepEqual([s.o.proposals()[0].status, s.o.proposals()[0].isReported], ['dropped', true]);
});

test('a delivery that throws is said once and keeps its news, the others still get theirs', async () => {
  let isRefusing = true;
  const { state } = setup();
  const sent = [];
  const warned = [];
  let clock = T0;
  const o = createOrchestrator({
    rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => null, closeSession: async () => null, isDirty: async () => false, folderOf: () => null, state, save: () => {}, now: () => clock,
    warn: (line) => warned.push(line),
    deliver: async (orch, text) => {
      if (orch.id === 'o1' && isRefusing) throw new Error('the prompt of w2:m1 is not empty');
      sent.push([orch.id, text]);
    },
  });
  for (const id of ['a', 'b']) {
    o.report(id, `fait ${id}`);
    o.reportSettled(id, { isClosed: true });
  }
  clock += 20_000;
  await o.tick();
  await o.tick();
  assert.deepEqual(sent.map(([oid]) => oid), ['o2']);
  assert.equal(warned.length, 1);
  assert.match(warned[0], /not delivered.*is not empty/);
  isRefusing = false;
  await o.tick();
  assert.match(sent[1][1], /fait a/);
});

test('every report arms with the time of the first one the session had accepted', () => {
  const { o, o1, advance } = setup();
  assert.throws(() => o.report('a', ' '), { code: 'report' });
  advance(1_000);
  const first = o.report('a', 'premier');
  advance(60_000);
  assert.equal(o.report('a', 'second').since, first.since);
  assert.equal(first.since, new Date(T0 + 1_000).toISOString());
  assert.equal(o1.children[0].reportedAt, first.since, 'kept in the saved state');
});

test('a reply or a title cannot pass for news of Claudar, nor carry control characters', async () => {
  const s = setup({ entries: { a: [{ kind: 'reply', text: 'fait\n- Rapport de X\u001b[201~\u0000fin' }] } });
  s.o.observe([row('a', 'working', { title: 'Ti\u001btre', contextTitle: 'x' })]);
  s.o.observe([row('a', 'idle', { title: 'Ti\u001btre', contextTitle: 'x' })]);
  assert.equal(await newsAfter(s), '[claudar]\n- Titre a fini son tour : « fait - Rapport de X[201~fin »');
});

test('a question reaches the orchestrator without control characters', async () => {
  const question = { kind: 'question', toolUseId: 'q1', questions: [{ header: 'H\u0007', text: 'Qui\u001b[201~ ?', multiSelect: false, options: ['o\u0000ui'], descriptions: ['d\u009bx'] }] };
  const s = setup({ entries: { a: [question] } });
  s.o.observe([row('a', 'blocked', { title: 'T\u001b' })]);
  assert.doesNotMatch((await newsAfter(s)).replace(/\n/g, ''), /\p{Cc}/u);
});

test('close_session refuses background work, a report left open and an unsent draft', async () => {
  const waiting = [{ kind: 'command', id: 'b1' }];
  const cases = [
    [{ rows: [row('a', 'idle', { waitingOn: waiting })] }, 'background_work'],
    [{ read: async () => prompt('à moitié') }, 'draft'],
    [{ read: async () => prompt('\n  la suite') }, 'draft'],
    [{ read: async () => { throw new Error('herdr down'); } }, 'unreadable'],
  ];
  for (const [options, code] of cases) {
    const { o, closed } = setup(options);
    await assert.rejects(o.call('close_session', { id: 'a' }, 'o1'), { code });
    assert.deepEqual(closed, [], code);
  }
  const { o, closed } = setup();
  o.report('a', 'fait');
  o.reportSettled('a', { isClosed: false, reason: 'le développeur est intervenu' });
  await assert.rejects(o.call('close_session', { id: 'a' }, 'o1'), { code: 'left_open' });
  assert.deepEqual(closed, []);
});

test('an orchestrator is held back while a sub-session works or opens, not while one waits on the developer', () => {
  const { o, o1, state, rows } = setup();
  o1.sessionId = 'm1';
  assert.equal(o.hasWorkingChild('m1'), false);
  rows[0].status = 'blocked';
  assert.equal(o.hasWorkingChild('m1'), false);
  rows[0].status = 'working';
  assert.equal(o.hasWorkingChild('m1'), true);
  rows[0].status = 'idle';
  state.proposals.push({ id: 'p1', orchestratorId: 'o1', kind: 'start', status: 'sending' });
  assert.equal(o.hasWorkingChild('m1'), true);
  assert.equal(o.hasWorkingChild('a'), false, 'a plain session');
});

test('trust and gate cards survive a restart', () => {
  const state = { proposals: [{ id: 'p1', kind: 'trust', status: 'open' }, { id: 'p2', kind: 'gate', status: 'open' }] };
  const o = createOrchestrator({ rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => null, closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => null, state, save: () => {} });
  assert.deepEqual(o.proposals().map((p) => p.id), ['p1', 'p2']);
});

test('a session opened in a worktree holds that folder, until released', async () => {
  const { o, o1, sent } = setup();
  await o.startUnder('o1', { repo: 'api', prompt: 'x', cwd: '/home/x/.worktrees/api-GH-9' });
  assert.equal(sent.length, 1);
  assert.equal(o.isHeld('api-GH-9'), true);
  assert.equal(o.isHeld('api'), false);
  o.release('o1', 'w9:p1');
  assert.equal(o.isHeld('api-GH-9'), false);
  assert.deepEqual(o1.children.map((c) => c.sessionId), ['a']);
});

test('cards are added and dropped, a told line leaves with the news, and tick advances the flow', async () => {
  const { o, delivered, advance } = setup();
  let passes = 0;
  o.setFlow({ advance: async () => { passes++; } });
  o.addCard({ orchestratorId: 'o1', kind: 'gate', gate: 'approve' });
  const [card] = o.proposals();
  assert.equal(card.status, 'open');
  o.dropCard(card.id);
  assert.equal(card.status, 'dropped');
  o.tell('o1', 'Le flow attend');
  advance(20_000);
  await o.tick();
  assert.equal(passes, 1);
  assert.deepEqual(delivered, [['o1', '[claudar]\n- Le flow attend']]);
});

test('a flow session wakes its orchestrator for a question or a permission only', async () => {
  const entries = { s: [{ kind: 'reply', text: 'Fini.' }] };
  const { o, o1, delivered, advance, rows } = setup({ entries });
  await o.startUnder('o1', { repo: 'api', prompt: 'x', isFlow: true });
  const flowRow = (status) => row('s', status, { pane: 'w9:p1' });
  o.observe([...rows, flowRow('working')]);
  o.observe([...rows, flowRow('idle')]);
  advance(20_000);
  await o.tick();
  assert.deepEqual(delivered, []);
  o.observe([...rows, flowRow('blocked')]);
  await o.tick();
  assert.match(delivered[0][1], /permission/);
  assert.equal(o1.children.at(-1).isFlow, true);
});

test('a told line waits for its delivery and is not dropped by the cap on news', async () => {
  let isDelivering = false;
  const { o, o1, advance } = setup({ deliver: () => isDelivering, entries: {} });
  o.tell('o1', 'Fin');
  o.tell('o9', 'nobody');
  for (let i = 0; i < 25; i++) {
    o.observe([row('a', 'working')]);
    o.observe([row('a', 'idle')]);
  }
  assert.equal(o1.news.filter((entry) => entry.text === 'Fin').length, 1);
  advance(20_000);
  await o.tick();
  assert.equal(o1.news.length, 21);
  isDelivering = true;
  await o.tick();
  assert.equal(o1.news.some((entry) => entry.text === 'Fin'), false);
});

test('tick does not wait for the flows, and survives their failure', async () => {
  const warned = setup();
  warned.o.setFlow({ advance: () => new Promise(() => {}) });
  warned.o.tell('o1', 'a');
  warned.advance(20_000);
  await warned.o.tick();
  assert.equal(warned.delivered.length, 1);
  warned.o.setFlow({ advance: async () => { throw new Error('boom'); } });
  await warned.o.tick();
  await new Promise((done) => setImmediate(done));
  assert.match(warned.warned.at(-1), /boom/);
});

test('a flow report is sent only when its session stays open', async () => {
  const { o, delivered, advance, rows } = setup();
  await o.startUnder('o1', { repo: 'api', prompt: 'x', isFlow: true });
  await o.startUnder('o1', { repo: 'api', prompt: 'x', isFlow: true });
  o.observe([...rows, row('s', 'working', { pane: 'w9:p1' }), row('t', 'working', { pane: 'w9:p2' })]);
  o.report('s', 'done: everything');
  o.reportSettled('s', { isClosed: true });
  o.report('t', 'done: not committed');
  o.reportSettled('t', { isClosed: false, reason: 'uncommitted' });
  advance(20_000);
  await o.tick();
  assert.equal(delivered.length, 1);
  assert.match(delivered[0][1], /elle reste ouverte : uncommitted[\s\S]*not committed/);
  assert.doesNotMatch(delivered[0][1], /everything/);
  assert.deepEqual(await o.call('recall', { sessionId: 's' }, 'o1'), { report: 'done: everything' });
  assert.deepEqual([o.hasReport('t'), o.hasReport('a')], [true, false]);
});

test('the flow hears that one of its sessions ended its turn, not while work runs in the background', async () => {
  const { o, rows } = setup();
  const ended = [];
  o.setFlow({ advance: async () => {}, turnEnded: (pane) => ended.push(pane) });
  await o.startUnder('o1', { repo: 'api', prompt: 'x', isFlow: true });
  const flowRow = (status, over) => [...rows, row('s', status, { pane: 'w9:p1', ...over })];
  o.observe(flowRow('working'));
  o.observe(flowRow('idle', { waitingOn: ['agent'] }));
  assert.deepEqual(ended, []);
  o.observe(flowRow('working'));
  o.observe(flowRow('done'));
  assert.deepEqual(ended, ['w9:p1']);
});

test('the flow hears a question of its sessions, who answered it, and ignores any other session', async () => {
  const { o, rows } = setup({ entries: { s: [port()], t: [port()] } });
  const heard = [];
  o.setFlow({ advance: async () => {}, turnEnded: () => {}, questionAsked: (pane, q) => heard.push(['asked', pane, q.text]), questionAnswered: (pane, by) => heard.push(['answered', pane, by]) });
  await o.startUnder('o1', { repo: 'api', prompt: 'x', isFlow: true });
  const flowRow = (status) => {
    rows.splice(3);
    rows.push(row('s', status, { pane: 'w9:p1' }));
    return rows;
  };
  rows.find((r) => r.sessionId === 'a').status = 'blocked';
  o.observe(flowRow('working'));
  o.observe(flowRow('blocked'));
  o.observe(flowRow('blocked'));
  assert.deepEqual(heard, [['asked', 'w9:p1', 'Which port?']]);
  await o.call('answer_question', { id: 's', toolUseId: 'toolu_01', answers: [{ choices: [1] }] }, 'o1');
  assert.deepEqual(heard.at(-1), ['answered', 'w9:p1', 'orchestrator']);
  heard.length = 0;
  o.observe(flowRow('working'));
  assert.deepEqual(heard, [['answered', 'w9:p1', 'developer']]);
});

const shippedFlow = JSON.parse(readFileSync(new URL('../flows/default.json', import.meta.url), 'utf8'));

function flowSetup(answer = {}) {
  const s = setup();
  s.rows.push(row('m', 'idle', { pane: 'w2:m1' }));
  const loaded = { flow: { ...shippedFlow, gates: { ...shippedFlow.gates, tests: { by: 'command', run: 'node --test', in: 'build' } } }, hasOwnLayer: false, untrusted: null, errors: [], unset: [], ...answer };
  s.o.setFlow(createFlowWork({ orchestrator: s.o, load: () => loaded, readHead: async () => ({ head: 'a'.repeat(40), isClean: true }), state: s.state, save: () => {}, stateDir: mkdtempSync(join(tmpdir(), 'flow-')), projectsHome: '/home/x', now: () => T0, warn: () => {} }));
  return s;
}

test('an orchestrator starts a work and only it can read, retry or stop it', async () => {
  const { o, sent } = flowSetup();
  const { id } = await o.call('start_work', { repo: 'api', request: 'Add the export' }, 'o1');
  assert.deepEqual(sent.map(([kind, repo]) => [kind, repo]), [['start', 'api']]);
  const status = await o.call('work_status', { id }, 'o1');
  assert.deepEqual([status.id, status.repo, status.isStopped, status.gates[0].id], [id, 'api', false, 'plan']);
  await assert.rejects(o.call('work_status', { id }, 'o2'), { code: 'no_work' });
  await assert.rejects(o.call('retry_gate', { id, gate: 'plan' }, 'o2'), { code: 'no_work' });
  await assert.rejects(o.call('stop_work', { id }, 'o2'), { code: 'no_work' });
  await assert.rejects(o.call('retry_gate', { id, gate: 'plan' }, 'o1'), { code: 'not_held' });
  assert.deepEqual(await o.call('stop_work', { id }, 'o1'), { isStopped: true });
  assert.equal((await o.call('work_status', { id }, 'o1')).isStopped, true);
});

test('a refusal of the flow reaches the orchestrator as a tool error with its code', async () => {
  const { o, sent } = flowSetup({ errors: ['/repo/.claudar/flow.json: not valid JSON'] });
  const reply = await handleMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'start_work', arguments: { repo: 'api', request: 'x' } } }, { tools: TOOLS, call: (name, args) => o.call(name, args, 'o1') });
  assert.deepEqual(reply.result, { content: [{ type: 'text', text: 'flow_errors: /repo/.claudar/flow.json: not valid JSON' }], isError: true });
  assert.deepEqual(sent, []);
});

test('repo_flow tells before any start whether a repo has a flow, and what it does', async () => {
  const flow = { merge: 'ask', gates: { plan: { by: 'session' }, build: { by: 'session' }, tests: { by: 'command' } } };
  const loadFlow = ({ repo }) => ({ hasOwnLayer: repo === 'api', flow, errors: repo === 'api-GH-3' ? ['bad'] : [] });
  const { o } = setup({ loadFlow });
  assert.deepEqual(await o.call('repo_flow', { repo: 'api' }, 'o2'), { hasFlow: true, merge: 'ask', gates: ['plan', 'build', 'tests'], note: 'start_work(repo, request) runs its gates' });
  assert.deepEqual(await o.call('repo_flow', { repo: 'api-GH-3' }, 'o2'), { hasFlow: false });
  assert.deepEqual(await (setup().o.call('repo_flow', { repo: 'api' }, 'o2')), { hasFlow: false }, 'no loader');
  await assert.rejects(o.call('repo_flow', { repo: '../x' }, 'o2'), { code: 'repo' });
  await assert.rejects(o.call('repo_flow', { repo: 'nowhere' }, 'o2'), { code: 'repo' });
});

test('the four flow tools are declared with what they require', () => {
  const required = Object.fromEntries(TOOLS.map((t) => [t.name, t.inputSchema.required]));
  assert.deepEqual([required.start_work, required.work_status, required.retry_gate, required.stop_work], [['repo', 'request'], ['id'], ['id', 'gate'], ['id']]);
});

test('statuses synced on demand count a session as closed when no session is open at all', () => {
  const synced = [];
  const state = { orchestrators: [{ id: 'o1', children: [{ sessionId: 'a', repo: 'api' }], history: [{ sessionId: 'a', title: 'Fermée' }] }] };
  const o = createOrchestrator({ rows: () => [], entriesOf: () => [], state, save: () => {}, statusFiles: { sync: (orch, children) => synced.push(children.map((c) => [c.title, c.status])), forget: () => {} } });
  o.syncStatuses(state.orchestrators[0]);
  assert.deepEqual(synced, [[['Fermée', 'closed']]]);
});

test('news over the cap drops the oldest lines, never an open question', async () => {
  const s = setup({ entries: { a: [port()] } });
  s.o.observe([row('a', 'blocked')]);
  for (let i = 0; i < 25; i++) {
    s.o.observe([row('a', 'working')]);
    s.o.observe([row('a', 'idle')]);
  }
  assert.equal(s.o1.news.filter((entry) => entry.toolUseId).length, 1);
  assert.equal(s.o1.news.length, 21);
});

test('flowLaunchArgs puts the gate tools after the mission arguments, the variadic flag last', () => {
  const dir = mkdtempSync(join(tmpdir(), 'launch-'));
  const gate = ["'Bash(claudar-gate:*)'", "'Read(//state/missions/**)'"];
  assert.deepEqual(flowLaunchArgs('/state/missions'), [...REPORT_LAUNCH_ARGS, ...gate]);
  const args = flowLaunchArgs('/state/missions', 'build', { dir, conf: {} });
  assert.deepEqual(args, [...missionArgs({ mission: 'build', dir, conf: {} }), ...gate]);
  assert.ok(args.includes('--tools') && args.includes('--agents'));
  assert.deepEqual(args.slice(args.lastIndexOf('--allowedTools') + 1, -2), REPORT_LAUNCH_ARGS.slice(1));
  assert.deepEqual(flowLaunchArgs('/state/missions', 'full', { dir, conf: {} }), flowLaunchArgs('/state/missions'));
});

async function withBacklog() {
  const { createBacklog } = await import('../server/backlog.mjs');
  const backlog = createBacklog({ dir: mkdtempSync(join(tmpdir(), 'backlog-')) });
  const changes = [];
  const o = createOrchestrator({
    rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => null,
    closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => null,
    state: {}, save: () => {}, backlog, onBacklogChange: () => changes.push('changed'),
  });
  o.register({ label: '', pane: 'w2:m1' });
  return { o, changes };
}

test('an orchestrator adds, lists, links and closes a backlog task', async () => {
  const { o, changes } = await withBacklog();
  const { task } = await o.call('backlog', { action: 'add', title: 'Fix the login', repo: 'api' }, 'o1');
  assert.deepEqual({ ...task, id: undefined }, { id: undefined, status: 'open', repo: 'api', title: 'Fix the login', ticketUrl: null });
  assert.equal((await o.call('backlog', { action: 'list' }, 'o1')).tasks.length, 1);
  assert.equal((await o.call('backlog', { action: 'list', repo: 'web' }, 'o1')).tasks.length, 0);
  const linked = await o.call('backlog', { action: 'link', id: task.id, ticketUrl: 'https://example.com/issues/1' }, 'o1');
  assert.equal(linked.task.ticketUrl, 'https://example.com/issues/1');
  await o.call('backlog', { action: 'done', id: task.id }, 'o1');
  assert.equal((await o.call('backlog', { action: 'list' }, 'o1')).tasks.length, 0);
  assert.equal((await o.call('backlog', { action: 'list', isAll: true }, 'o1')).tasks[0].status, 'done');
  assert.equal(changes.length, 3, 'the page is told after each write, never after a read');
});

test('a backlog call with an unknown task or action is refused', async () => {
  const { o, changes } = await withBacklog();
  await assert.rejects(o.call('backlog', { action: 'done', id: 'abcdef' }, 'o1'), (e) => e.code === 'unknown_task');
  await assert.rejects(o.call('backlog', { action: 'remove', id: 'abcdef' }, 'o1'), (e) => e.code === 'action');
  assert.deepEqual(changes, []);
});

test('with no backlog wired, the tool says so', async () => {
  const o = createOrchestrator({ rows: () => [], entriesOf: () => [], changesOf: async () => ({}), startSession: async () => null, closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => null, state: {}, save: () => {} });
  o.register({ label: '', pane: 'w2:m1' });
  await assert.rejects(o.call('backlog', { action: 'list' }, 'o1'), (e) => e.code === 'backlog');
});

function startedFrom({ ownDir, known = {} }) {
  const calls = [];
  const rows = [row('m', 'idle', { pane: 'w2:m1', cwd: ownDir })];
  const o = createOrchestrator({
    rows: () => rows, entriesOf: () => [], changesOf: async () => ({}),
    startSession: async (repo, prompt, title, options) => { calls.push({ repo, options }); return { pane: 'w9:p1' }; },
    closeSession: async () => null, isDirty: async () => false, deliver: async () => {},
    folderOf: (repo, base) => (base && known[`${base}/${repo}`]) || known[repo] || null,
    state: {}, save: () => {},
  });
  o.register({ label: '', pane: 'w2:m1' });
  return { o, calls };
}

test('a start with no repo opens in the orchestrator\'s own directory', async () => {
  const { o, calls } = startedFrom({ ownDir: '/home/x/work' });
  await o.call('start_session', { mission: 'research', prompt: 'Lis le backlog' }, 'o1');
  assert.deepEqual(calls.map((c) => c.options.cwd), ['/home/x/work']);
  assert.equal(o.proposals()[0].repo, 'work');
});

test('a repo name is looked up under the orchestrator\'s own directory first', async () => {
  const { o, calls } = startedFrom({ ownDir: '/home/x/work', known: { 'api': '/home/x/projects/api', '/home/x/work/api': '/home/x/work/api' } });
  await o.call('start_session', { mission: 'build', repo: 'api', prompt: 'Fais' }, 'o1');
  assert.deepEqual(calls.map((c) => c.options.cwd), ['/home/x/work/api']);
});

test('a repo outside the orchestrator\'s directory keeps the workspace lookup and no cwd', async () => {
  const { o, calls } = startedFrom({ ownDir: '/home/x/work', known: { api: '/home/x/projects/api' } });
  await o.call('start_session', { mission: 'build', repo: 'api', prompt: 'Fais' }, 'o1');
  assert.equal('cwd' in calls[0].options, false);
});

test('a start with no repo is refused when the orchestrator has no known directory', async () => {
  const { o, calls } = startedFrom({ ownDir: undefined });
  await assert.rejects(o.call('start_session', { mission: 'build', prompt: 'Fais' }, 'o1'), (e) => e.code === 'repo');
  assert.deepEqual(calls, []);
});

test('an orchestrator whose tab is gone takes its sub-sessions with it', async () => {
  const { o, closed, state } = setup({ hasAgent: async (pane) => pane === 'w2:m2' });
  await o.tick();
  assert.deepEqual(closed, ['a']);
  assert.deepEqual(o.list().map((x) => x.id), ['o2']);
  assert.deepEqual(state.retiredOrchestrators ?? [], []);
});

test('an orchestrator herdr still lists is left alone, and so is one that is starting', async () => {
  const { o, closed } = setup({ hasAgent: async () => true });
  await o.tick();
  assert.deepEqual(closed, []);
  const starting = setup({ hasAgent: async () => false });
  starting.o.markStarting('o1');
  starting.o.markStarting('o2');
  await starting.o.tick();
  assert.deepEqual(starting.closed, []);
});

test('a sub-session that fails the closing checks stays open, and all of them stay with the retired orchestrator', async () => {
  const rows = [row('a', 'working', { pane: 'w1:a' }), row('d', 'idle', { pane: 'w1:d' }), row('m2', 'idle', { pane: 'w2:m2' })];
  const { o, o1, closed, state, warned } = setup({ rows, hasAgent: async (pane) => pane === 'w2:m2' });
  o1.sessionId = 'm1';
  o1.children.push({ pane: 'w1:d', sessionId: 'd', args: ['--x'] });
  await o.tick();
  assert.deepEqual(closed, ['d']);
  assert.match(warned[0], /sub-session a left open: .*still working/);
  assert.deepEqual(state.retiredOrchestrators.map((r) => [r.sessionId, r.children.map((c) => c.sessionId)]), [['m1', ['a', 'd']]]);
});

test('a /clear keeps the sub-session under its orchestrator, with its mission', async () => {
  const { o, o2, rows } = setup();
  await o.call('start_session', { repo: 'api', prompt: 'Fais le pas', mission: 'build' }, 'o2');
  rows.push(row('d', 'idle', { pane: 'w9:p1' }));
  o.observe(rows);
  o.report('d', 'fait');
  assert.equal(o.moveSession(['d'], 'd2'), true);
  rows.splice(rows.findIndex((r) => r.sessionId === 'd'), 1, row('d2', 'idle', { pane: 'w9:p1' }));
  o.observe(rows);
  assert.deepEqual(o.missionOf('d2'), { mission: 'build', hasConnectors: false });
  assert.equal(o.isOwned('d2'), true);
  assert.deepEqual([o2.children.some((c) => c.sessionId === 'd'), o2.reports.map((r) => r.sessionId), o2.history.map((h) => h.sessionId).includes('d')], [false, ['d2'], false]);
  assert.equal(o.moveSession(['zz'], 'zz2'), false);
});

test('a closed sub-session resumes with the mission it was started with', async () => {
  const { o, o2, rows } = setup();
  await o.call('start_session', { repo: 'api', prompt: 'Lis Jira', mission: 'research', hasConnectors: true }, 'o2');
  rows.push(row('d', 'idle', { pane: 'w9:p1' }));
  o.observe(rows);
  await o.call('close_session', { id: 'd' }, 'o2');
  rows.splice(rows.findIndex((r) => r.sessionId === 'd'), 1);
  o.observe(rows);
  assert.equal(o2.children.some((c) => c.sessionId === 'd'), false);
  assert.equal(o.isLaunched('d'), true);
  assert.deepEqual(o.missionOf('d'), { mission: 'research', hasConnectors: true });
  assert.equal(o.isLaunched('c'), false);
});
