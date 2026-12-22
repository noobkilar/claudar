import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startRoutes } from '../server/startroutes.mjs';
import { missionArgs } from '../server/missions.mjs';

const forge = { id: 'github:github.com/a/claudar#123', source: 'github', key: 'GH-123', label: 'claudar#123', repo: 'claudar', title: 'Real title', type: 'Issue', url: 'https://github.com/a/claudar/issues/123' };
const jira = { id: 'jira:ABC-1', source: 'jira', key: 'ABC-1', label: 'ABC-1', repo: null, title: 'T', type: 'Bug', url: 'https://x/browse/ABC-1' };

function setup() {
  const started = [];
  const routes = startRoutes({
    ORCHESTRATOR_REPO: 'start',
    directoryForRepo: (repo) => `/w/${repo}`,
    herdr: { snapshot: async () => ({ workspaces: [{ workspace_id: 'ws-claudar', label: 'claudar' }, { workspace_id: 'ws-start', label: 'start' }] }) },
    launcher: { start: async (args) => { started.push(args); return { pane: 'p1' }; } },
    tickets: { list: async () => ({ sources: [], tickets: [forge] }), find: async (id) => [forge, jira].find((t) => t.id === id) ?? null },
  });
  return { routes, started };
}

test('an unknown ticket starts nothing', async () => {
  const { routes, started } = setup();
  assert.deepEqual(await routes['POST /start/ticket']({ body: { id: 'github:nope' } }), { status: 404, json: { code: 'unknown_ticket' } });
  assert.equal(started.length, 0);
});

test('a forge ticket starts in its repository, named by the developer when they chose a name', async () => {
  const { routes, started } = setup();
  await routes['POST /start/ticket']({ body: { id: forge.id, title: 'Mon nom' } });
  await routes['POST /start/ticket']({ body: { id: forge.id } });
  assert.deepEqual(started.map((s) => s.label), ['Mon nom', 'claudar#123']);
  const [{ cwd, workspaceId, prompt }] = started;
  assert.deepEqual([cwd, workspaceId], ['/w/claudar', 'ws-claudar']);
  assert.match(prompt, /^On commence GH-123 : Real title\n/);
});

test('a Jira ticket starts in the start repository', async () => {
  const { routes, started } = setup();
  await routes['POST /start/ticket']({ body: { id: jira.id } });
  assert.deepEqual([started[0].cwd, started[0].workspaceId], ['/w/start', 'ws-start']);
});

test('the list is what the sources read', async () => {
  const { routes } = setup();
  assert.deepEqual(await routes['GET /tickets'](), { json: { sources: [], tickets: [forge] } });
});

const SID = '11111111-0000-4000-8000-000000000000';
process.env.XDG_RUNTIME_DIR = mkdtempSync(join(tmpdir(), 'resume-'));
function resumeSetup(status, { closeCode = null, own = null, later = {}, screen = '', isOwned = false, launchArgs, isLive = true, mission = { mission: 'full', hasConnectors: false }, launchError = null } = {}) {
  const calls = [];
  const armed = [];
  const placed = [];
  const closed = [];
  const launched = [];
  let isOpening = false;
  const routes = startRoutes({
    PORT: 3020,
    allRows: () => (isLive ? [{ sessionId: SID, pane: 'w1:p1', status, cwd: '/w/claudar', title: 'Une session', workspace: { id: 'w1' }, ...(isOpening && later) }] : []),
    closeTabOf: async (id, options) => { calls.push(['close', id]); closed.push(options); return closeCode; },
    herdr: { focus: async () => {}, snapshot: async () => ({ focusedPaneId: 'w1:p1' }), read: async () => screen },
    launcher: { resume: async (args) => { isOpening = true; await args.beforeStart?.(); launched.push(args.args); placed.push([args.workspaceId, args.focus]); calls.push(['resume', args.sessionId, (args.args?.length ?? 0) > 0]); if (launchError) throw launchError; return { pane: 'w1:p9' }; } },
    orchestrator: { adopt: () => own, syncStatuses: (o) => calls.push(['statuses', o.id]), promote: () => null, markStarting: (id) => calls.push(['mark', id]), endStarting: (id) => calls.push(['unmark', id]), register: ({ label }) => ({ id: 'o1', label }), isChild: () => false, isOwned: (id) => isOwned && id === SID, isLaunched: (id) => isOwned && id === SID, argsOf: () => launchArgs, missionOf: () => mission },
    relauncher: { arm: (id) => armed.push(id) },
    persist: () => {}, projectsHome: '/p', state: { mcpSecret: 's' },
  });
  return { routes, calls, armed, placed, closed, launched };
}

test('a live session at rest is closed, then resumed as an orchestrator, when asked to be replaced', async () => {
  const { routes, calls } = resumeSetup('idle');
  const answer = await routes['POST /resume']({ body: { sessionId: SID, isOrchestrator: true, replaceLive: true } });
  assert.deepEqual(calls, [['close', SID], ['mark', 'o1'], ['statuses', 'o1'], ['resume', SID, true]]);
  assert.equal(answer.json.pane, 'w1:p9');
});

test('a live session at work is left alone, and a live one without the ask only gets focus', async () => {
  const busy = resumeSetup('working');
  assert.deepEqual(await busy.routes['POST /resume']({ body: { sessionId: SID, isOrchestrator: true, replaceLive: true } }), { status: 409, json: { code: 'busy' } });
  assert.deepEqual(busy.calls, []);
  const plain = resumeSetup('idle');
  assert.deepEqual((await plain.routes['POST /resume']({ body: { sessionId: SID, isOrchestrator: true } })).json, { pane: 'w1:p1', isLive: true });
  assert.deepEqual(plain.calls, []);
});

test('a plain live session at rest is closed and resumed through the launcher when asked to be replaced', async () => {
  const { routes, calls, placed } = resumeSetup('idle');
  const answer = await routes['POST /resume']({ body: { sessionId: SID, replaceLive: true } });
  assert.deepEqual(placed, [['w1', true]]);
  assert.deepEqual(calls, [['close', SID], ['resume', SID, false]]);
  assert.equal(answer.json.pane, 'w1:p9');
  const busy = resumeSetup('working');
  assert.deepEqual(await busy.routes['POST /resume']({ body: { sessionId: SID, replaceLive: true } }), { status: 409, json: { code: 'busy' } });
  assert.deepEqual(busy.calls, []);
});

test('a live session whose tab does not close is not started a second time', async () => {
  const { routes, calls } = resumeSetup('idle', { closeCode: 'no_tab' });
  await assert.rejects(routes['POST /resume']({ body: { sessionId: SID, replaceLive: true } }), (e) => e.status === 409 && e.code === 'no_tab');
  assert.deepEqual(calls, [['close', SID]]);
});

test('a relaunch is kept for later even at work, refused for a closed session', async () => {
  const ask = (setup, sessionId = SID) => setup.routes['POST /session/relaunch']({ body: { sessionId } });
  const working = resumeSetup('working');
  assert.equal((await ask(working)).status, 202);
  assert.deepEqual(working.armed, [SID]);
  assert.deepEqual(working.calls, []);
  const closed = await ask(working, '22222222-0000-4000-8000-000000000000');
  assert.deepEqual([closed.status, closed.json.code], [409, 'not_live']);
});

test('an open orchestrator is replaced with its prompt and tools, in its space', async () => {
  const own = { id: 'o4', label: 'Release', sessionId: SID, pane: 'w1:p1' };
  const { routes, calls, placed } = resumeSetup('idle', { own });
  await routes['POST /resume']({ body: { sessionId: SID, replaceLive: true } });
  assert.deepEqual(calls, [['mark', 'o4'], ['statuses', 'o4'], ['close', SID], ['resume', SID, true]]);
  assert.deepEqual(placed, [['w1', true]]);
  assert.equal(own.pane, 'w1:p9');
});

test('nothing is closed when work or a draft shows up while the new tab opens', async () => {
  const rule = '─'.repeat(40);
  const cases = [
    [{ later: { status: 'working' } }, {}],
    [{ later: { waitingOn: [{ id: 't1' }] } }, { isRelaunch: true }],
    [{ screen: `${rule}\n❯ un brouillon\n${rule}` }, { isRelaunch: true }],
  ];
  for (const [world, extra] of cases) {
    const { routes, calls } = resumeSetup('idle', world);
    await assert.rejects(routes['POST /resume']({ body: { sessionId: SID, replaceLive: true, ...extra } }), (e) => e.code === 'busy');
    assert.deepEqual(calls, []);
  }
});

test('an orchestrator whose launch fails loses its starting mark, and the error stays', async () => {
  const { routes, calls } = resumeSetup('idle', { own: { id: 'o4', label: 'Release', sessionId: SID, pane: 'w1:p1' }, launchError: new Error('no pane') });
  await assert.rejects(routes['POST /resume']({ body: { sessionId: SID, replaceLive: true } }), /no pane/);
  assert.deepEqual(calls, [['mark', 'o4'], ['statuses', 'o4'], ['close', SID], ['resume', SID, true], ['unmark', 'o4']]);
});

test('the replaced session loses its own pane, not the others of its tab', async () => {
  const { routes, closed } = resumeSetup('idle');
  await routes['POST /resume']({ body: { sessionId: SID, replaceLive: true } });
  assert.deepEqual(closed, [{ isPaneOnly: true }]);
});

test('a sub-session comes back allowed to run claudar-report, another session gets no such argument', async () => {
  const home = process.env.HOME;
  process.env.HOME = mkdtempSync(join(tmpdir(), 'home-'));
  mkdirSync(join(process.env.HOME, '.claude', 'projects', 'p'), { recursive: true });
  writeFileSync(join(process.env.HOME, '.claude', 'projects', 'p', `${SID}.jsonl`), `${JSON.stringify({ type: 'user', cwd: '/w/claudar', message: { content: 'x' } })}\n`);
  // Page resume, claudar-relaunch, autocompact heal.
  const ways = [[{}, { isLive: false }], [{ replaceLive: true, isRelaunch: true }, {}], [{ replaceLive: true }, {}]];
  try {
    for (const [body, options] of ways) {
      for (const [isOwned, expected] of [[true, [['--allowedTools', "'Bash(claudar-report:*)'"]]], [false, [undefined]]]) {
        const { routes, launched } = resumeSetup('idle', { ...options, isOwned, screen: `${'─'.repeat(20)}\n❯ \n${'─'.repeat(20)}` });
        await routes['POST /resume']({ body: { sessionId: SID, ...body } });
        assert.deepEqual(launched, expected, JSON.stringify(body));
      }
      const flowSession = resumeSetup('idle', { ...options, isOwned: true, launchArgs: ['--allowedTools', 'x'], screen: `${'─'.repeat(20)}\n❯ \n${'─'.repeat(20)}` });
      await flowSession.routes['POST /resume']({ body: { sessionId: SID, ...body } });
      assert.deepEqual(flowSession.launched, [['--allowedTools', 'x']]);
    }
  } finally {
    process.env.HOME = home;
  }
});

test('a sub-session comes back with its mission', async () => {
  const home = process.env.HOME;
  process.env.HOME = mkdtempSync(join(tmpdir(), 'home-'));
  mkdirSync(join(process.env.HOME, '.claude', 'projects', 'p'), { recursive: true });
  writeFileSync(join(process.env.HOME, '.claude', 'projects', 'p', `${SID}.jsonl`), `${JSON.stringify({ type: 'user', cwd: '/w/claudar', message: { content: 'x' } })}\n`);
  try {
    const mission = { mission: 'build', hasConnectors: true };
    const { routes, launched } = resumeSetup('idle', { isLive: false, isOwned: true, mission });
    await routes['POST /resume']({ body: { sessionId: SID } });
    const expected = missionArgs({ ...mission, dir: join(process.env.XDG_RUNTIME_DIR, 'claudar') });
    assert.ok(expected.includes('--tools'));
    assert.deepEqual(launched, [expected]);
  } finally {
    process.env.HOME = home;
  }
});

function spaceSetup(rows) {
  const started = [];
  const routes = startRoutes({
    allRows: () => rows,
    spaces: { startTarget: async () => ({ workspaceId: 'w2', dir: null }) },
    herdr: {},
    projectsHome: '/h/projects',
    launcher: { start: async (args) => { started.push(args); return { pane: 'p1' }; } },
  });
  return { routes, started };
}

test('a session started in a space with no folder of its own opens where the menu says', async () => {
  const workspace = { id: 'w2' };
  const { routes, started } = spaceSetup([{ cwd: '/h/projects/demo', workspace }, { cwd: '/h/projects/demo/src', workspace }, { cwd: '/elsewhere', workspace: { id: 'other' } }]);
  await routes['POST /start']({ body: { space: 'w2', prompt: 'x' } });
  assert.equal(started[0].cwd, '/h/projects/demo');
});

test('a space whose sessions share no folder starts in the projects folder', async () => {
  const { routes, started } = spaceSetup([]);
  await routes['POST /start']({ body: { space: 'w2', prompt: 'x' } });
  assert.equal(started[0].cwd, '/h/projects');
});

test('resuming a session with no transcript is refused with a sentence the page can translate', async () => {
  const routes = startRoutes({ allRows: () => [], orchestrator: { adopt: () => null } });
  const answer = await routes['POST /resume']({ body: { sessionId: '00000000-0000-0000-0000-000000000000' } });
  assert.deepEqual(answer, { status: 400, json: { code: 'no_transcript', message: 'Aucun transcript trouvé pour cette session.' } });
});

test('a resumed orchestrator brings back the sub-sessions closed with it, and leaves the open ones', async () => {
  const CLOSED = '33333333-0000-4000-8000-000000000000';
  const OPEN = '44444444-0000-4000-8000-000000000000';
  const home = mkdtempSync(join(tmpdir(), 'home-'));
  mkdirSync(join(home, '.claude', 'projects', 'api'), { recursive: true });
  writeFileSync(join(home, '.claude', 'projects', 'api', `${CLOSED}.jsonl`), `${JSON.stringify({ type: 'user', cwd: '/w/api', message: { role: 'user', content: 'go' } })}\n`);
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  try {
    const own = { id: 'o4', label: 'Release', sessionId: SID, pane: null, children: [{ sessionId: CLOSED, args: ['--x'] }, { sessionId: OPEN }] };
    const launched = [];
    const routes = startRoutes({
      PORT: 3020,
      allRows: () => [{ sessionId: OPEN, pane: 'w1:p2', status: 'idle', cwd: '/w/api' }],
      herdr: { focus: async () => {}, snapshot: async () => ({}) },
      launcher: { resume: async (args) => { launched.push([args.sessionId, args.args, args.isRemote]); return { pane: `w1:${launched.length}` }; } },
      orchestrator: { adopt: () => own, syncStatuses: () => {}, markStarting: () => {}, endStarting: () => {}, isChild: () => true, isOwned: () => true, isLaunched: () => true, argsOf: () => undefined, missionOf: () => ({ mission: 'full', hasConnectors: false }) },
      persist: () => {}, projectsHome: '/p', state: { mcpSecret: 's' },
    });
    writeFileSync(join(home, '.claude', 'projects', 'api', `${SID}.jsonl`), `${JSON.stringify({ type: 'user', cwd: '/w/claudar', message: { role: 'user', content: 'go' } })}\n`);
    await routes['POST /resume']({ body: { sessionId: SID, isOrchestrator: true } });
    assert.deepEqual(launched.map(([id, args, isRemote]) => [id, id === CLOSED ? args : null, isRemote]), [[SID, null, undefined], [CLOSED, ['--x'], false]]);
    assert.equal(own.children[0].pane, 'w1:2');
  } finally {
    process.env.HOME = previousHome;
  }
});
