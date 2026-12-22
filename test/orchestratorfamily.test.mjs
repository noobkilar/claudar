import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOrchestrator } from '../server/orchestrator.mjs';
import { createHub } from '../server/hub.mjs';

const row = (sessionId, pane, over = {}) => ({ sessionId, pane, title: `Titre ${sessionId}`, cwd: `/x/${sessionId}`, status: 'idle', ...over });
const make = (state) => createOrchestrator({ rows: () => [], entriesOf: () => [], changesOf: async () => ({}), sendPrompt: async () => {}, startSession: async () => ({}), closeSession: async () => null, isDirty: async () => false, deliver: async () => {}, folderOf: () => '/x', state, save: () => {} });

test('a closed session stays in the history, and counts in the family', () => {
  const state = {};
  const o = make(state);
  const orch = o.register({ label: 'x', pane: 'w1:o' });
  orch.children.push({ pane: 'w1:a', repo: 'api', sessionId: null });
  o.observe([row('orch', 'w1:o'), row('a', 'w1:a')]);
  orch.children = [];
  o.observe([row('orch', 'w1:o')]);
  const [entry] = o.list()[0].history;
  assert.deepEqual([entry.sessionId, entry.title, entry.repo, Boolean(entry.closedAt)], ['a', 'Titre a', 'api', true]);
  assert.deepEqual(o.familyOf('orch'), ['a']);
  assert.deepEqual(o.familyOf('a'), []);
});

const stamp = new Date().toISOString();
const usageLine = (tokens) => `${JSON.stringify({ timestamp: stamp, type: 'assistant', message: { id: `m${tokens}`, usage: { input_tokens: tokens, output_tokens: 0 }, content: [] } })}\n`;

test('the spend of a family includes sessions that are gone, read from their transcript', async () => {
  const root = mkdtempSync(join(tmpdir(), 'fam-'));
  mkdirSync(join(root, '-p'));
  writeFileSync(join(root, '-p', 'orch.jsonl'), usageLine(100));
  writeFileSync(join(root, '-p', '11111111-1111-1111-1111-111111111111.jsonl'), usageLine(300));
  const herdr = { snapshot: async () => ({ agents: [{ pane_id: 'w1:o', agent: 'claude', agent_status: 'idle', agent_session: { value: 'orch' }, cwd: '/x' }], panes: [], tabs: [] }) };
  const hub = createHub({ herdr, root, pollMs: 10_000 });
  await hub.poll();
  assert.equal(hub.spentSince('orch', 0), 100);
  assert.equal(hub.spentSince('11111111-1111-1111-1111-111111111111', 0), 300);
  assert.equal(hub.spentSince('22222222-2222-2222-2222-222222222222', 0), 0);
});
