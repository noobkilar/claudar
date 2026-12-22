import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAddonSync } from '../server/addonsync.mjs';

function setup(active) {
  const state = {};
  let saves = 0;
  const ids = { now: active };
  return { state, ids, saves: () => saves, sync: createAddonSync({ state, save: () => { saves += 1; }, activeIds: () => ids.now }) };
}

test('an addon switched on after a session was first seen is inactive in it, one switched off adds nothing', () => {
  const t = setup(['api']);
  t.sync.see('s1');
  assert.deepEqual(t.sync.inactiveOf('s1'), []);
  t.ids.now = ['api', 'browser'];
  assert.deepEqual(t.sync.inactiveOf('s1'), ['browser']);
  t.ids.now = [];
  assert.deepEqual(t.sync.inactiveOf('s1'), []);
});

test('a session is recorded once, a session never seen says nothing, and the memory is kept and bounded', () => {
  const t = setup(['api']);
  t.sync.see('s1');
  t.ids.now = ['api', 'browser'];
  t.sync.see('s1');
  assert.equal(t.saves(), 1);
  assert.deepEqual(t.sync.inactiveOf('s1'), ['browser']);
  assert.deepEqual(t.sync.inactiveOf('unknown'), []);
  assert.deepEqual(t.state.sessionAddons.s1, ['api']);
  for (let i = 0; i < 600; i += 1) t.sync.see(`x${i}`);
  assert.ok(Object.keys(t.state.sessionAddons).length <= 500);
  assert.deepEqual(t.sync.inactiveOf('s1'), []);
});

test('the hub puts the inactive addons on a row and tells when a session first shows', async () => {
  const { createHub } = await import('../server/hub.mjs');
  const seen = [];
  const herdr = { snapshot: async () => ({ agents: [{ agent: 'claude', agent_session: { value: 'aaaaaaaa-0000-4000-8000-000000000000' }, pane_id: 'p1', tab_id: 't', workspace_id: 'w', agent_status: 'idle', cwd: '/tmp' }], panes: [{ pane_id: 'p1', tab_id: 't' }], tabs: [], workspaces: [] }) };
  const hub = createHub({ herdr, root: '/nonexistent', onNewSession: (id) => seen.push(id), inactiveAddonsOf: () => ['browser'] });
  await hub.poll();
  assert.deepEqual(seen, ['aaaaaaaa-0000-4000-8000-000000000000']);
  assert.deepEqual(hub.rows().attended.concat(hub.rows().unattended).map((r) => r.inactiveAddons), [['browser']]);
});
