import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crumbsOf, addonsIn, normalizeLayout } from '../web/format.js';
import { subagentView } from '../server/subagents.mjs';

const orchestrators = [{ id: 'o1', label: 'Release', pane: 'p1', sessionId: 'orch', children: [{ sessionId: 'exec' }], history: [{ sessionId: 'exec' }, { sessionId: 'spec' }] }];
const rows = [{ sessionId: 'orch', pane: 'p1', title: 'Release' }, { sessionId: 'exec', pane: 'p2', title: 'Exécution' }];
const path = (args) => crumbsOf({ orchestrators, rows, ...args }).map((c) => `${c.kind}:${c.label}`);

test('the trail goes from the orchestrator down to the agent of an agent', () => {
  assert.deepEqual(path({ selected: 'orch' }), ['session:Release']);
  assert.deepEqual(path({ selected: 'exec' }), ['orchestrator:Release', 'session:Exécution']);
  assert.deepEqual(path({ selected: 'exec', subagent: { sessionId: 'exec', agentId: 'b', title: 'Vérifie', parents: [{ id: 'a', title: 'Implémente' }] } }),
    ['orchestrator:Release', 'session:Exécution', 'agent:Implémente', 'agent:Vérifie']);
});

test('a closed session sits under its orchestrator, and so do its agents', () => {
  const past = { sessionId: 'spec', closedTitle: 'Spec' };
  assert.deepEqual(path({ selected: 'orch', past }), ['orchestrator:Release', 'past:Spec']);
  assert.deepEqual(path({ selected: 'orch', subagent: { sessionId: 'spec', agentId: 'a', title: 'Relit', past, parents: [] } }), ['orchestrator:Release', 'past:Spec', 'agent:Relit']);
});

test('an agent view names the agents above it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sub-'));
  const session = join(dir, 's.jsonl');
  mkdirSync(join(dir, 's', 'subagents'), { recursive: true });
  writeFileSync(session, '');
  const agent = (id, toolUseId, description, calls = []) => {
    writeFileSync(join(dir, 's', 'subagents', `agent-${id}.meta.json`), JSON.stringify({ toolUseId, description }));
    writeFileSync(join(dir, 's', 'subagents', `agent-${id}.jsonl`), calls.map((c) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: c, name: 'Agent', input: {} }] } })).join('\n') + '\n');
  };
  agent('a', 'tu_session', 'Implémente', ['tu_child']);
  agent('b', 'tu_child', 'Vérifie');
  assert.deepEqual(subagentView(session, 'b').parents, [{ id: 'a', title: 'Implémente' }]);
  assert.deepEqual(subagentView(session, 'a').parents, []);
});

test('the sub-sessions tab comes after Sous-agents in the bottom dock, whatever was saved', () => {
  const layout = normalizeLayout({ places: { orchestration: { dock: 'right', order: 100 }, subagents: { dock: 'left', order: 0 }, stats: { dock: 'bottom', order: 0 } } }, ['tests', 'subagents', 'stats', 'orchestration']);
  assert.deepEqual(addonsIn(layout, 'bottom'), ['tests', 'subagents', 'orchestration', 'stats']);
});
