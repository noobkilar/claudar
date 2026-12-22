import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fresh, repo } from './helpers-gitrepo.mjs';
import { createSelfCloser, hasUncommittedChanges, isAloneInTab } from '../server/selfclose.mjs';

const screen = (typed = '') => `${'─'.repeat(20)}\n❯ ${typed}\n${'─'.repeat(20)}`;

function setup({ status = 'working', isDirty = async () => false, read = async () => screen(), close = async () => null, isAlone = async () => true, store = {}, onSettled = () => {}, hasHeldMessage } = {}) {
  let clock = Date.parse('2026-12-16T10:00:00Z');
  const rows = { a: { sessionId: 'a', pane: 'w1:a', cwd: '/home/x/a', status, waitingOn: [] } };
  const closed = [];
  const settled = [];
  const entries = { a: [] };
  const orphans = new Set();
  const closer = createSelfCloser({
    rowOf: (id) => rows[id], entriesOf: (id) => entries[id], isOwned: (id) => !orphans.has(id), isAlone, read, isDirty, hasHeldMessage,
    close: async (id) => { closed.push(id); return close(id); },
    onSettled: (id, outcome) => { onSettled(id); settled.push([id, outcome]); },
    now: () => clock, store, save: () => {},
  });
  const advance = (ms) => (clock += ms);
  // The reporting turn ends, then the session stays at rest long enough to be closed.
  const rest = async (ms = 2_000) => { rows.a.status = 'idle'; await closer.tick(); advance(ms); await closer.tick(); };
  const at = (ms) => new Date(clock + ms).toISOString();
  return { closer, rows, closed, settled, store, advance, rest, entries, orphans, at };
}

const kept = (reason, more) => [['a', { isClosed: false, reason, ...more }]];

test('a reporting session is closed once it has been at rest for 2 s', async () => {
  const s = setup();
  s.closer.arm('a');
  await s.closer.tick();
  await s.rest(1_999);
  assert.deepEqual(s.closed, []);
  s.advance(1);
  await s.closer.tick();
  await s.closer.tick();
  assert.deepEqual(s.closed, ['a']);
  assert.deepEqual(s.settled, [['a', { isClosed: true }]]);
  assert.deepEqual(s.store, {});
});

test('uncommitted changes keep it open', async () => {
  const s = setup({ isDirty: async () => true });
  s.closer.arm('a');
  await s.rest();
  assert.deepEqual([s.closed, s.settled], [[], kept('changements non commités')]);
});

test('a folder that is no repository counts as clean, one git cannot read does not', async () => {
  const fail = (stderr) => async () => { throw Object.assign(new Error('Command failed: git'), { stderr }); };
  const plain = setup({ isDirty: fail('fatal: not a git repository (or any of the parent directories): .git') });
  plain.closer.arm('a');
  await plain.rest();
  assert.deepEqual(plain.closed, ['a']);
  const broken = setup({ isDirty: fail('fatal: detected dubious ownership in repository') });
  broken.closer.arm('a');
  await broken.rest();
  assert.deepEqual([broken.closed, broken.settled], [[], kept('vérification impossible')]);
});

test('a session that works again after a rest that lasted is left open', async () => {
  for (const status of ['working', 'blocked']) {
    const s = setup();
    s.closer.arm('a');
    s.rows.a.status = 'idle';
    await s.closer.tick();
    s.advance(2_000);
    s.rows.a.status = status;
    await s.closer.tick();
    await s.rest(5_000);
    assert.deepEqual([s.closed, s.settled], [[], kept('elle a repris')], status);
  }
});

test('a momentary rest does not count: the close stays armed', async () => {
  for (const status of ['working', 'blocked']) {
    const s = setup();
    s.closer.arm('a');
    await s.rest(1_999);
    s.rows.a.status = status;
    await s.closer.tick();
    s.advance(60_000);
    await s.closer.tick();
    assert.deepEqual(s.settled, [], status);
    await s.rest();
    assert.deepEqual(s.closed, ['a'], status);
  }
});

test('a close is armed until it settles', async () => {
  const s = setup();
  assert.equal(s.closer.isArmed('a'), false);
  s.closer.arm('a');
  assert.equal(s.closer.isArmed('a'), true);
  await s.rest();
  assert.equal(s.closer.isArmed('a'), false);
});

test('a session that resumes while the checks run is not closed', async () => {
  const s = setup({ isDirty: async () => { s.rows.a.status = 'working'; return false; } });
  s.closer.arm('a');
  await s.rest();
  assert.deepEqual([s.closed, s.settled], [[], []]);
  await s.closer.tick();
  assert.deepEqual(s.settled, kept('elle a repris'));
});

test('a typed draft, an unreadable screen or a task still running keeps it open', async () => {
  const cases = [
    [{ read: async () => screen('à moitié') }, 'son prompt n\'est pas vide'],
    [{ read: async () => { throw new Error('herdr down'); } }, 'vérification impossible'],
  ];
  for (const [options, reason] of cases) {
    const s = setup(options);
    s.closer.arm('a');
    await s.rest();
    assert.deepEqual([s.closed, s.settled], [[], kept(reason)]);
  }
  const busy = setup();
  busy.rows.a.waitingOn = [{ kind: 'bash', id: 't1' }];
  busy.closer.arm('a');
  await busy.rest();
  assert.deepEqual([busy.closed, busy.settled], [[], kept('une tâche tourne encore')]);
});

test('a close that fails is said, not retried', async () => {
  for (const close of [async () => 'no_tab', async () => { throw new Error('herdr down'); }]) {
    const s = setup({ close });
    s.closer.arm('a');
    await s.rest();
    await s.closer.tick();
    assert.deepEqual([s.closed, s.settled], [['a'], kept('sa fermeture a échoué')]);
  }
});

test('a session reopened in another pane is left alone', async () => {
  const s = setup();
  s.closer.arm('a');
  await s.closer.tick();
  s.rows.a.pane = 'w9:p1';
  await s.rest();
  assert.deepEqual([s.closed, s.settled], [[], kept('elle a été rouverte ailleurs', { hasLeftPane: true })]);
});

test('a session gone from the rows is given up after 30 s, not at once', async () => {
  const s = setup();
  s.closer.arm('a');
  delete s.rows.a;
  await s.closer.tick();
  s.advance(29_000);
  await s.closer.tick();
  assert.deepEqual(s.settled, []);
  s.advance(1_000);
  await s.closer.tick();
  assert.deepEqual([s.closed, s.settled], [[], kept('elle n\'est plus ouverte', { hasLeftPane: true })]);
});

test('after a restart it waits 2 s again, and still remembers the turn had ended', async () => {
  // Stepped back to work during the checks: the rest is stored, the outcome is not told yet.
  const s = setup({ isDirty: async () => { s.rows.a.status = 'working'; return false; } });
  s.closer.arm('a');
  await s.rest();
  const stored = JSON.parse(JSON.stringify(s.store));
  const again = setup({ status: 'idle', store: stored });
  again.advance(60_000);
  await again.closer.tick();
  assert.deepEqual(again.closed, []);
  again.rows.a.status = 'working';
  await again.closer.tick();
  assert.deepEqual(again.settled, kept('elle a repris'));
});

test('a tab holding other panes, or one that cannot be read, keeps it open', async () => {
  const snapshot = (panes) => ({ snapshot: async () => ({ panes }) });
  const own = { pane_id: 'w1:a', tab_id: 't1' };
  assert.equal(await isAloneInTab(snapshot([own, { pane_id: 'w1:b', tab_id: 't2' }]), 'w1:a'), true);
  assert.equal(await isAloneInTab(snapshot([own, { pane_id: 'w1:sh', tab_id: 't1' }]), 'w1:a'), false);
  await assert.rejects(isAloneInTab(snapshot([]), 'w1:a'));
  const cases = [
    [async () => false, 'son onglet contient d\'autres panneaux'],
    [async () => { throw new Error('herdr down'); }, 'vérification impossible'],
  ];
  for (const [isAlone, reason] of cases) {
    const s = setup({ isAlone });
    s.closer.arm('a');
    await s.rest();
    assert.deepEqual([s.closed, s.settled], [[], kept(reason)]);
  }
});

test('a session no orchestrator owns any more is not closed', async () => {
  const s = setup();
  s.closer.arm('a');
  await s.closer.tick();
  s.orphans.add('a');
  await s.rest();
  assert.deepEqual([s.closed, s.settled], [[], kept('aucun orchestrateur ne la suit plus')]);
  let orphans;
  const during = setup({ isAlone: async () => { orphans.add('a'); return true; } });
  orphans = during.orphans;
  during.closer.arm('a');
  await during.rest();
  assert.deepEqual(during.closed, []);
});

test('a multi-line draft with an empty first line keeps it open', async () => {
  const s = setup({ read: async () => screen('\n  la suite du message') });
  s.closer.arm('a');
  await s.rest();
  assert.deepEqual([s.closed, s.settled], [[], kept('son prompt n\'est pas vide')]);
});

test('a developer message or interrupt after the report keeps it open', async () => {
  for (const kind of ['prompt', 'command', 'shell', 'interrupt', 'answer']) {
    const s = setup();
    s.closer.arm('a');
    s.entries.a.push({ kind, at: s.at(1) });
    await s.rest();
    assert.deepEqual([s.closed, s.settled], [[], kept('le développeur est intervenu')], kind);
  }
  const before = setup();
  before.entries.a.push({ kind: 'prompt', at: before.at(-1_000) });
  before.closer.arm('a');
  before.entries.a.push({ kind: 'tool_result', at: before.at(1) }, { kind: 'reply', at: before.at(2) });
  await before.rest();
  assert.deepEqual(before.closed, ['a']);
  const unread = setup();
  unread.closer.arm('a');
  delete unread.entries.a;
  await unread.rest();
  assert.deepEqual([unread.closed, unread.settled], [[], kept('vérification impossible')]);
});

test('the outcome is told while the entry is still stored', async () => {
  const seen = [];
  const store = {};
  const s = setup({ store, onSettled: (id) => seen.push(id in store) });
  s.closer.arm('a');
  await s.rest();
  assert.deepEqual([seen, store], [[true], {}]);
});

test('git says what is uncommitted, untracked files included, and a broken worktree is not clean', async () => {
  const dir = repo({ 'a.txt': 'a' });
  assert.equal(await hasUncommittedChanges(dir), false);
  execFileSync('git', ['-C', dir, 'config', 'status.showUntrackedFiles', 'no']);
  writeFileSync(join(dir, 'new.txt'), 'x');
  assert.equal(await hasUncommittedChanges(dir), true);
  const broken = fresh();
  writeFileSync(join(broken, '.git'), `gitdir: ${join(broken, 'gone')}\n`);
  for (const [cwd, isClosed] of [[fresh(), true], [broken, false]]) {
    const s = setup({ isDirty: hasUncommittedChanges });
    s.rows.a.cwd = cwd;
    s.closer.arm('a');
    await s.rest();
    assert.equal(s.closed.length === 1, isClosed, cwd);
  }
});

test('a developer prompt between two reports keeps it open, an orchestrator message does not', async () => {
  for (const [kind, isClosed] of [['prompt', false], ['message', true]]) {
    const s = setup();
    const since = s.at(0);
    s.closer.arm('a', since);
    s.entries.a.push({ kind, at: s.at(1) });
    s.advance(60_000);
    s.closer.arm('a', since);
    await s.rest();
    assert.equal(s.closed.length === 1, isClosed, kind);
    if (!isClosed) assert.deepEqual(s.settled, kept('le développeur est intervenu'));
  }
});

test('a message held for the session keeps it open, also one held while the checks run', async () => {
  const held = setup({ hasHeldMessage: (id) => id === 'a' });
  held.closer.arm('a');
  await held.rest();
  assert.deepEqual([held.closed, held.settled], [[], kept('un message attend d\'être envoyé')]);
  let isHeld = false;
  const during = setup({ hasHeldMessage: () => isHeld, isAlone: async () => { isHeld = true; return true; } });
  during.closer.arm('a');
  await during.rest();
  assert.deepEqual([during.closed, during.settled], [[], []]);
});
