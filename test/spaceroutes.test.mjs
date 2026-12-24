import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spaceRoutes } from '../server/spaceroutes.mjs';
import { createKeptSpaces } from '../server/keptspaces.mjs';
import { commonFolderOf, groupBySpace } from '../web/format.js';

const home = mkdtempSync(join(tmpdir(), 'kept-'));
mkdirSync(join(home, 'work', 'api'), { recursive: true });
mkdirSync(join(home, 'work', '.hidden'));

const rig = (rows = [], workspaces = [], held = [], options = {}) => {
  const calls = [];
  const state = {};
  const herdr = {
    snapshot: async () => ({ workspaces }),
    createWorkspace: async (a) => { calls.push(['create', a]); return { workspace_id: 'w9' }; },
    renameWorkspace: async (...a) => { calls.push(['rename', ...a]); },
    closeWorkspace: async (...a) => { calls.push(['close', ...a]); },
    movePaneToWorkspace: async (...a) => { calls.push(['move', ...a]); },
  };
  const kept = createKeptSpaces({ state, persist: () => {}, herdr, home });
  return { calls, state, kept, routes: spaceRoutes({ allRows: () => rows, held: () => held, herdr, kept, home, startFolder: home, ...options }) };
};

test('a space is a name and a folder inside home, kept without any workspace', async () => {
  const { calls, kept, routes } = rig();
  const res = await routes['POST /spaces/create']({ body: { label: '  Boulot ', dir: join(home, 'work') } });
  assert.match(res.json.id, /^sp_[0-9a-f]{8}$/);
  assert.deepEqual(kept.all().map((s) => [s.label, s.dir]), [['Boulot', join(home, 'work')]]);
  assert.deepEqual(calls, []);
  assert.equal((await routes['POST /spaces/create']({ body: { label: 'x', dir: '/etc' } })).status, 400);
  assert.equal((await routes['POST /spaces/create']({ body: { label: 'x', dir: join(home, 'nope') } })).status, 400);
  await assert.rejects(routes['POST /spaces/create']({ body: { label: ' ', dir: home } }));
});

test('a kept space shows once its workspace is gone, and under its own label while it is live', async () => {
  const { kept } = rig();
  const space = kept.create({ label: 'Boulot', dir: join(home, 'work') });
  assert.deepEqual(kept.merge([]).map((s) => [s.id, s.isKept, s.paneCount]), [['root', true, 0], [space.id, true, 0]], 'the default root space is always there');
  space.workspaceId = 'w3';
  const merged = kept.merge([{ id: 'w3', label: 'boulot', number: 2, paneCount: 1 }, { id: 'w4', label: 'other', number: 3, paneCount: 1 }]);
  assert.deepEqual(merged.map((s) => [s.id, s.isKept, s.label]), [['root', 'root'], ['w3', 'Boulot'], ['w4', 'other']].map(([id, label]) => [id, id !== 'w4', label]));
  const reused = kept.merge([{ id: 'w3', label: 'something else', number: 2, paneCount: 1 }]);
  assert.deepEqual(reused.map((s) => s.id), ['root', 'w3', space.id]);
});

test('starting in a kept space makes its workspace again, in its folder', async () => {
  const { calls, kept } = rig();
  const space = kept.create({ label: 'Boulot', dir: join(home, 'work') });
  const target = await kept.startTarget(space.id);
  assert.deepEqual(target, { workspaceId: 'w9', dir: join(home, 'work') });
  assert.deepEqual(calls, [['create', { cwd: join(home, 'work'), label: 'Boulot' }]]);
  assert.equal(kept.find(space.id).workspaceId, 'w9');
});

test('a space with a session in it is not deleted; an empty kept one is forgotten and its workspace closed', async () => {
  const live = rig([{ sessionId: 's1', pane: 'w1:p1', workspace: { id: 'w1' } }]);
  assert.equal((await live.routes['POST /spaces/delete']({ body: { id: 'w1' } })).status, 409);
  assert.equal((await live.routes['POST /spaces/delete']({ body: { id: 'w2' } })).status, 204);
  assert.deepEqual(live.calls, [['close', 'w2']]);
  const { calls, kept, routes } = rig();
  const space = kept.create({ label: 'Boulot', dir: join(home, 'work') });
  space.workspaceId = 'w5';
  await routes['POST /spaces/delete']({ body: { id: space.id } });
  assert.deepEqual(kept.all(), []);
  assert.deepEqual(calls, [['close', 'w5']]);
});

test('rename follows the kept space and its workspace', async () => {
  const { calls, kept, routes } = rig();
  const space = kept.create({ label: 'Boulot', dir: join(home, 'work') });
  space.workspaceId = 'w5';
  await routes['POST /spaces/rename']({ body: { id: 'w5', label: 'Travail' } });
  assert.equal(kept.find(space.id).label, 'Travail');
  assert.deepEqual(calls, [['rename', 'w5', 'Travail']]);
  await assert.rejects(routes['POST /spaces/rename']({ body: { id: '../x', label: 'a' } }));
});

test('a session moves to another space, a kept one included, and a move to its own space does nothing', async () => {
  const { calls, kept, routes } = rig([{ sessionId: 's1', pane: 'w1:p1', workspace: { id: 'w1' } }]);
  await routes['POST /spaces/move-session']({ body: { sessionId: 's1', space: 'w2' } });
  await routes['POST /spaces/move-session']({ body: { sessionId: 's1', space: 'w1' } });
  const space = kept.create({ label: 'Boulot', dir: join(home, 'work') });
  await routes['POST /spaces/move-session']({ body: { sessionId: 's1', space: space.id } });
  assert.equal((await routes['POST /spaces/move-session']({ body: { sessionId: 'nope', space: 'w2' } })).status, 404);
  assert.deepEqual(calls, [['move', 'w1:p1', 'w2'], ['create', { cwd: join(home, 'work'), label: 'Boulot' }], ['move', 'w1:p1', 'w9']]);
});

test('the menu lists an empty space beside the ones that hold sessions, with its folder', () => {
  const rows = [{ sessionId: 's1', status: 'idle', workspace: { id: 'w1', label: 'A', number: 1 } }];
  const spaces = [{ id: 'w1', label: 'A', number: 1 }, { id: 'sp_00000001', label: 'Vide', number: 10000, dir: '/home/x/work', isKept: true }];
  const groups = groupBySpace(rows, spaces);
  assert.deepEqual(groups.map((g) => [g.id, g.rows.length, g.dir, g.isKept]), [['w1', 1, null, false], ['sp_00000001', 0, '/home/x/work', true]]);
});

test('the default root space starts in the live workspace carrying its name, or makes one in the projects folder', async () => {
  const { calls, kept } = rig();
  assert.deepEqual(await kept.startTarget('root'), { workspaceId: 'w9', dir: home });
  assert.deepEqual(calls, [['create', { cwd: home, label: 'root' }]]);
  assert.equal(kept.merge([{ id: 'w1', label: 'Root', number: 1, paneCount: 2 }]).some((s) => s.id === 'root'), false, 'a live root workspace is not shown twice');
});

test('a space with no folder of its own shows the folder its sessions share', () => {
  assert.equal(commonFolderOf(['/home/dev/projects/api', '/home/dev/projects/web']), '/home/dev/projects');
  assert.equal(commonFolderOf(['/home/dev/projects/api']), '/home/dev/projects/api');
  assert.equal(commonFolderOf(['/home/a', '/opt/b']), null, 'nothing deeper than the root in common');
  assert.equal(commonFolderOf([null]), null);
  const [group] = groupBySpace([{ sessionId: 'a', cwd: '/home/dev/projects/api', workspace: { id: 'w1', label: 'x', number: 1 } }], []);
  assert.equal(group.dir, '/home/dev/projects/api');
});

test('a space may sit outside home only on a folder the system dialog just returned', async () => {
  const outside = mkdtempSync(join(tmpdir(), 'outside-'));
  const { kept } = rig();
  assert.equal(kept.create({ label: 'Dehors', dir: outside }), null, 'a typed path outside home');
  assert.equal(kept.create({ label: 'Dehors', dir: outside, isPicked: true })?.dir, outside);
});

test('the system dialog starts in the projects folder, falls back to home, and a cancel creates nothing', async () => {
  const herdr = {};
  const kept = createKeptSpaces({ state: {}, persist: () => {}, herdr, home });
  const starts = [];
  const answer = { path: join(home, 'work') };
  const routes = spaceRoutes({ allRows: () => [], herdr, kept, home, startFolder: join(home, 'missing'), pick: async ({ start }) => { starts.push(start); return answer; } });
  const res = await routes['POST /fs/pick']({ body: {} });
  assert.deepEqual(starts, [home]);
  assert.equal(res.json.path, join(home, 'work'));
  assert.equal(res.json.name, 'work');
  delete answer.path; answer.isCancelled = true;
  assert.deepEqual((await routes['POST /fs/pick']({ body: {} })).json, { isCancelled: true });
});

test('a space holding a session on a startup dialog is not deleted', async () => {
  const { calls, routes } = rig([], [], [{ pane: 'w4:p1', workspaceId: 'w4' }]);
  assert.equal((await routes['POST /spaces/delete']({ body: { id: 'w4' } })).status, 409);
  assert.deepEqual(calls, []);
});

test('creating a space has its folder trusted, and a refused folder is never trusted', async () => {
  const trusted = [];
  const { kept, routes } = rig([], [], [], { trustFolder: async (dir) => { trusted.push(dir); return true; } });
  const res = await routes['POST /spaces/create']({ body: { label: 'Boulot', dir: join(home, 'work') } });
  assert.deepEqual(res.json, { id: kept.all()[0].id, isTrusted: true });
  await routes['POST /spaces/create']({ body: { label: 'x', dir: '/etc' } });
  assert.deepEqual(trusted, [join(home, 'work')]);
});
