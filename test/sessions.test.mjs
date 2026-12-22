import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowOf, orderRows, dayTotal } from '../server/sessions.mjs';

const agent = (over = {}) => ({ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle', agent_session: { value: 's1' }, terminal_title_stripped: 'Title', cwd: '/h/proj', ...over });
const facts = (over = {}) => ({ weighted: 10, contextFill: 0.1, lastActivityAt: '2026-12-08T10:00:00Z', hasHumanPrompt: true, keepAlive: false, isRemoteReachable: false, ...over });

test('blocked first then working then idle then done', () => {
  const rows = ['done', 'idle', 'blocked', 'working', 'unknown'].map((s, i) => rowOf(agent({ pane_id: `p${i}`, agent_status: s }), facts()));
  assert.deepEqual(orderRows(rows).attended.map((r) => r.status), ['blocked', 'done', 'working', 'idle', 'unknown']);
});

test('inside a status the newest minute comes first, then the title', () => {
  const a = rowOf(agent({ pane_id: 'a', terminal_title_stripped: 'Mep support' }), facts({ lastActivityAt: '2026-12-08T09:00:00Z' }));
  const b = rowOf(agent({ pane_id: 'b', terminal_title_stripped: 'Message de Barbara' }), facts({ lastActivityAt: '2026-12-08T11:00:10Z' }));
  const c = rowOf(agent({ pane_id: 'c', terminal_title_stripped: 'élan' }), facts({ lastActivityAt: '2026-12-08T11:00:50Z' }));
  const d = rowOf(agent({ pane_id: 'd', terminal_title_stripped: 'Alpha' }), facts({ lastActivityAt: '2026-12-08T12:00:00Z' }));
  assert.deepEqual(orderRows([b, c, a, d]).attended.map((r) => r.pane), ['d', 'c', 'b', 'a']);
  assert.deepEqual(orderRows([a, b, c, d]).attended.map((r) => r.pane), ['d', 'c', 'b', 'a']);
});

test('a session with no human prompt is unattended', () => {
  const row = rowOf(agent(), facts({ hasHumanPrompt: false }));
  assert.equal(row.unattended, true);
  assert.deepEqual(orderRows([row]).unattended, [row]);
});

test('title falls back to the cwd\'s last segment', () => {
  assert.equal(rowOf(agent({ terminal_title_stripped: '' }), facts()).title, 'proj');
  assert.equal(rowOf(agent({ terminal_title_stripped: 'Claude Code', cwd: '/h/x' }), facts()).title, 'x');
});

test('day total counts unattended separately', () => {
  const rows = [rowOf(agent(), facts({ weighted: 10 })), rowOf(agent({ pane_id: 'p2' }), facts({ weighted: 5, hasHumanPrompt: false }))];
  assert.deepEqual(dayTotal(rows), { weighted: 15, unattendedWeighted: 5 });
});

test('a row carries isRemoteReachable from its facts', () => {
  assert.equal(rowOf(agent(), facts({ isRemoteReachable: true })).isRemoteReachable, true);
});

test('a row carries the herdr workspace (space) its pane lives in', () => {
  const row = rowOf({ pane_id: 'w7:p3', agent_status: 'idle', workspace_id: 'w7' }, { workspace: { id: 'w7', label: 'alerts', number: 4 } });
  assert.deepEqual(row.workspace, { id: 'w7', label: 'alerts', number: 4 });
  assert.equal(rowOf({ pane_id: 'w2:p1', agent_status: 'idle' }, {}).workspace, null);
});

test('a row is named after what the session is about, never after its pane id', () => {
  const generic = { pane_id: 'w3:pM', agent_status: 'idle', terminal_title_stripped: 'Claude Code', cwd: '/' };
  assert.equal(rowOf(generic, { transcriptTitle: 'mon partage decran est bugger' }).title, 'mon partage decran est bugger');
  assert.equal(rowOf({ ...generic, cwd: '/home/x/compose' }, {}).title, 'compose');
  assert.equal(rowOf(generic, { tabLabel: 'startup error' }).title, 'startup error');
  assert.equal(rowOf(generic, {}).title, 'Session sans titre');
  assert.equal(rowOf({ ...generic, terminal_title_stripped: 'Fix claudar' }, { transcriptTitle: 'autre' }).title, 'Fix claudar');
});

test('a name Dev gave wins over the title Claude Code keeps updating', () => {
  const named = { pane_id: 'w2:p1', agent_status: 'idle', terminal_title_stripped: 'Titre IA du moment', cwd: '/x/api' };
  assert.equal(rowOf(named, { customTitle: 'Mon chantier', transcriptTitle: 'Mon chantier' }).title, 'Mon chantier');
  assert.equal(rowOf(named, { transcriptTitle: 'Titre IA' }).title, 'Titre IA du moment');
});

test('a row keeps both names: the one Dev gave and the context one, for chatmode', () => {
  const agent = { pane_id: 'w2:p1', agent_status: 'idle', terminal_title_stripped: 'Correctifs CI', cwd: '/x/api', label: null };
  const row = rowOf(agent, { customTitle: 'Leviers', transcriptTitle: 'Leviers' });
  assert.equal(row.title, 'Leviers');
  assert.equal(row.contextTitle, 'Correctifs CI');
  assert.equal(rowOf(agent, {}).contextTitle, 'Correctifs CI');
});

test('a question herdr cannot see (multi-select reads idle) still makes the session blocked', () => {
  assert.equal(rowOf(agent({ pane_id: 'q', agent_status: 'idle' }), facts({ hasPendingQuestion: true })).status, 'blocked');
  assert.equal(rowOf(agent({ pane_id: 'q', agent_status: 'working' }), facts({ hasPendingQuestion: true })).status, 'working');
  assert.equal(rowOf(agent({ pane_id: 'q', agent_status: 'idle' }), facts({ hasPendingQuestion: false })).status, 'idle');
});

test('the title Claude Code generates wins over the herdr tab name; a /rename wins over both', () => {
  assert.equal(rowOf(agent({ terminal_title_stripped: 'Ticket ABC-9229' }), facts({ tabLabel: 'bug support' })).title, 'Ticket ABC-9229');
  assert.equal(rowOf(agent({ terminal_title_stripped: 'Ticket ABC-9229' }), facts({ tabLabel: 'bug support', customTitle: 'Support' })).title, 'Support');
});
test('a default name recorded as the session name gives way to the title Claude Code keeps', () => {
  const row = rowOf(agent({ terminal_title_stripped: 'Valider la MR 5344', cwd: '/home/x/acme-orchestrator' }), facts({ customTitle: 'Nouvelle session', tabLabel: 'Nouvelle session' }));
  assert.equal(row.title, 'Valider la MR 5344');
});

test('a terminal titled with the default name falls back to the transcript title', () => {
  const row = rowOf(agent({ terminal_title_stripped: 'Nouvelle session' }), facts({ transcriptTitle: 'valider la MR 5344' }));
  assert.equal(row.title, 'valider la MR 5344');
});

test('a session whose turn ended on an unanswered question is blocked before anyone looks at it', () => {
  assert.equal(rowOf(agent({ pane_id: 'q', agent_status: 'done' }), facts({ hasPendingQuestion: true })).status, 'blocked');
  assert.equal(rowOf(agent({ pane_id: 'q', agent_status: 'done' }), facts({ hasPendingQuestion: false })).status, 'done');
});

test('a name the developer gave replaces the herdr label', () => {
  const named = rowOf(agent({ label: 'tab-x' }), { ...facts(), customTitle: 'Mon nom' });
  assert.equal(named.label, null);
  assert.equal(named.title, 'Mon nom');
  assert.equal(rowOf(agent({ label: 'tab-x' }), facts()).label, 'tab-x');
});
