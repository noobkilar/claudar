import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withPaneSessions } from '../server/panesessions.mjs';

const sessionsDir = (files) => {
  const dir = mkdtempSync(join(tmpdir(), 'panes-'));
  for (const [pid, file] of Object.entries(files)) writeFileSync(join(dir, `${pid}.json`), JSON.stringify(file));
  return dir;
};
const agent = (sessionId) => ({ pane_id: 'p1', agent: 'claude', agent_session: sessionId ? { value: sessionId } : null });
const herdrOf = (reported, { pids = [10], groupId = 10 } = {}) => {
  const asked = [];
  return {
    asked,
    snapshot: async () => ({ agents: [agent(reported)], panes: [] }),
    processInfo: async (pane) => {
      asked.push(pane);
      return { foreground_process_group_id: groupId, foreground_processes: pids.map((pid) => ({ pid })) };
    },
  };
};
const idOf = async (herdr, dir) => (await withPaneSessions(herdr, { dir }).snapshot()).agents[0].agent_session?.value ?? null;
const cli = (sessionId) => ({ sessionId, entrypoint: 'cli' });

test('a reported id that is a live cli session is kept without asking for the processes', async () => {
  const herdr = herdrOf('mine');
  assert.equal(await idOf(herdr, sessionsDir({ 10: cli('mine') })), 'mine');
  assert.deepEqual(herdr.asked, []);
});

test('a finished headless run gives the pane back to its foreground session', async () => {
  assert.equal(await idOf(herdrOf('headless'), sessionsDir({ 10: cli('mine') })), 'mine');
});

test('a headless run still going does not take the pane', async () => {
  const dir = sessionsDir({ 10: cli('mine'), 11: { sessionId: 'headless', entrypoint: 'sdk-cli' } });
  assert.equal(await idOf(herdrOf('headless'), dir), 'mine');
});

test('the group leader wins over another foreground session', async () => {
  const dir = sessionsDir({ 9: cli('other'), 10: cli('mine') });
  assert.equal(await idOf(herdrOf('headless', { pids: [9, 10] }), dir), 'mine');
});

test('the reported id stays when no foreground process is a cli session', async () => {
  const dir = sessionsDir({ 10: { sessionId: 'headless', entrypoint: 'sdk-cli' } });
  assert.equal(await idOf(herdrOf('headless'), dir), 'headless');
});

test('the reported id stays when herdr cannot tell the processes', async () => {
  const herdr = { ...herdrOf('reported'), processInfo: async () => { throw new Error('unknown method'); } };
  assert.equal(await idOf(herdr, sessionsDir({ 10: cli('mine') })), 'reported');
});

test('an agent with no id yet is left alone: it has not passed its startup dialogs', async () => {
  const herdr = herdrOf(null);
  assert.equal(await idOf(herdr, sessionsDir({ 10: cli('mine') })), null);
  assert.deepEqual(herdr.asked, []);
});
