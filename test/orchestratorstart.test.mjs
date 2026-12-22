import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { orchestratorRoutes } from '../server/orchestratorroutes.mjs';
import { createOrchestratorStarter } from '../server/orchestratorstart.mjs';

process.env.XDG_RUNTIME_DIR = mkdtempSync(join(tmpdir(), 'claudar-orch-'));

function setup({ isWaiting = false } = {}) {
  const started = [];
  const routes = orchestratorRoutes({
    ORCHESTRATOR_REPO: 'main-repo', PORT: 1, allRows: () => [], projectsHome: '/srv', persist: () => {}, state: { mcpSecret: 's' },
    directoryForRepo: (repo) => `/srv/${repo}`,
    herdr: { snapshot: async () => ({ workspaces: [{ workspace_id: 'w7', label: 'api' }] }), createWorkspace: async () => ({ workspace_id: 'w9' }) },
    launcher: { start: async (args) => { started.push(args); return { pane: 'w7:p1', ...(isWaiting && { isWaiting }) }; } },
    orchestrator: { register: ({ label }) => ({ id: 'o1', label: label || 'Orchestrateur 1' }), forget: () => {}, syncStatuses: () => {}, markStarting: () => {} },
  });
  return { start: (body) => routes['POST /orchestrator/start']({ body }), started };
}

test('an orchestrator starts in the chosen repo, in its space, with its first prompt', async () => {
  const { start, started } = setup();
  await start({ label: 'Release', repo: 'api', prompt: 'Livre la v2' });
  assert.deepEqual([started[0].cwd, started[0].workspaceId, started[0].prompt, started[0].label], ['/srv/api', 'w7', 'Livre la v2', 'Release']);
});

test('no repo means the workspace root, and the menu button keeps the start repo', async () => {
  const { start, started } = setup();
  await start({ label: '', repo: '' });
  await start({ label: '' });
  assert.deepEqual(started.map((s) => s.cwd), ['/srv', '/srv/main-repo']);
});

test('an orchestrator held on a dialog says so', async () => {
  const { start } = setup({ isWaiting: true });
  assert.equal((await start({ repo: 'api', prompt: 'x' })).json.isWaiting, true);
});

test('a session taken back as an orchestrator keeps its id and gets the orchestrator arguments', async () => {
  const resumed = [];
  const o = { id: 'o2', label: 'Reprise' };
  const start = createOrchestratorStarter({
    PORT: 1, projectsHome: '/srv', persist: () => {}, state: { mcpSecret: 's' }, herdr: {},
    launcher: { resume: async (args) => { resumed.push(args); return { pane: 'w7:p2' }; } },
    orchestrator: { promote: () => null, register: () => o, forget: () => {}, syncStatuses: () => {}, markStarting: () => {} },
  });
  const sessionId = '3037c141-fc5a-4123-899b-9b37430756b0';
  await start({ label: 'Reprise', cwd: '/srv/api', sessionId });
  assert.deepEqual([o.sessionId, o.pane, resumed[0].sessionId, resumed[0].args.includes('claudar-orchestrator')], [sessionId, 'w7:p2', sessionId, true]);
});

test('a detected orchestrator taken back keeps its sub-sessions, and stays detected if the launch fails', async () => {
  const sessionId = '3037c141-fc5a-4123-899b-9b37430756b0';
  const detected = { id: 'o3', label: 'Mes règles', sessionId, children: [{ pane: 'w1:p2' }] };
  const demoted = [];
  const launcher = { resume: async () => ({ pane: 'w7:p3' }) };
  const start = createOrchestratorStarter({
    PORT: 1, projectsHome: '/srv', persist: () => {}, state: { mcpSecret: 's' }, herdr: {}, launcher,
    orchestrator: { promote: () => detected, demote: (id) => demoted.push(id), endStarting: (id) => demoted.push(`unmarked ${id}`), register: () => assert.fail('a second entry'), forget: () => assert.fail('forgotten'), syncStatuses: () => {}, markStarting: () => {} },
  });
  assert.equal((await start({ label: 'x', cwd: '/srv/api', sessionId })).children.length, 1);
  launcher.resume = async () => { throw new Error('no pane'); };
  await assert.rejects(start({ label: 'x', cwd: '/srv/api', sessionId }), /no pane/);
  assert.deepEqual(demoted, ['unmarked o3', 'o3']);
});

test('the statuses of an orchestrator taken back are written before it is launched', async () => {
  const calls = [];
  const o = { id: 'o2', label: 'Reprise' };
  const start = createOrchestratorStarter({
    PORT: 1, projectsHome: '/srv', persist: () => {}, state: { mcpSecret: 's' }, herdr: {},
    launcher: { resume: async () => { calls.push('launch'); return { pane: 'w7:p2' }; } },
    orchestrator: { promote: () => null, register: () => o, forget: () => {}, syncStatuses: (target) => calls.push(target.id), markStarting: () => {} },
  });
  await start({ label: 'Reprise', cwd: '/srv/api', sessionId: '3037c141-fc5a-4123-899b-9b37430756b0' });
  assert.deepEqual(calls, ['o2', 'launch']);
});

test('an orchestrator is marked as starting before its tab exists', async () => {
  const calls = [];
  const start = createOrchestratorStarter({
    PORT: 1, projectsHome: '/srv', persist: () => {}, state: { mcpSecret: 's' }, herdr: { snapshot: async () => ({ workspaces: [{ workspace_id: 'w7', label: 'root' }] }) },
    launcher: { start: async () => { calls.push('launch'); return { pane: 'w7:p1' }; } },
    orchestrator: { register: () => ({ id: 'o4', label: 'x' }), forget: () => {}, syncStatuses: () => {}, markStarting: (id) => calls.push(id) },
  });
  await start({ label: 'x', cwd: '/srv' });
  assert.deepEqual(calls, ['o4', 'launch']);
});

function focusSetup({ focus = async () => {} } = {}) {
  const focused = [];
  const routes = orchestratorRoutes({
    herdr: { focus: async (pane) => { focused.push(pane); await focus(); } },
    orchestrator: { list: () => [{ id: 'o1', children: [] }, { id: 'o2', children: [{ pane: 'w2:p23' }] }] },
  });
  return { post: (pane) => routes['POST /orchestrator/focus']({ body: { pane } }), focused };
}

test('the tab of a sub-session is focused by its pane', async () => {
  const { post, focused } = focusSetup();
  assert.deepEqual(await post('w2:p23'), { status: 204 });
  assert.deepEqual(focused, ['w2:p23']);
});

test('only a pane listed as a sub-session is focused', async () => {
  const { post, focused } = focusSetup();
  assert.deepEqual(await post('w9:p1'), { status: 400, json: { code: 'not_child' } });
  assert.deepEqual(focused, []);
});

test('a tab herdr cannot focus is said gone', async () => {
  const { post } = focusSetup({ focus: async () => { throw new Error('agent not found'); } });
  assert.deepEqual(await post('w2:p23'), { status: 404, json: { code: 'gone' } });
});
