import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compactCommand, createAutoCompact, midTurnNotePrompt, notePathOf, notePrompt, resumePrompt } from '../server/autocompact.mjs';
import { isPromptEmpty } from '../server/suggestion.mjs';

const RULE = '─'.repeat(30);
const EMPTY = `${RULE}\n❯ \u001b[2mTry "fix lint"\u001b[0m\n${RULE}\n`;
const DRAFT = `${RULE}\n❯ je tape un truc\n${RULE}\n`;
const T0 = Date.parse('2026-12-09T15:00:00Z');

test('isPromptEmpty ignores the dimmed suggestion but not a draft', () => {
  assert.equal(isPromptEmpty(EMPTY), true);
  assert.equal(isPromptEmpty(DRAFT), false);
  assert.equal(isPromptEmpty('no prompt here'), false);
});

function setup({ screen: initial = EMPTY, used = 260_000, files = new Set(), hasQueued = () => false, base = null, isMarked = () => true, store = {}, language = 'fr' } = {}) {
  let clock = T0;
  const screen = { value: initial };
  const sent = [];
  const keys = [];
  const settings = {};
  const ctx = { s1: { used, percent: used / 4000 } };
  const ac = createAutoCompact({
    herdr: { read: async () => screen.value, prompt: async (pane, text) => sent.push([pane, text]), sendKeys: async (pane, k) => keys.push(k) },
    contextOf: (id) => ctx[id] ?? null,
    settings, save: () => {}, now: () => clock, exists: (p) => files.has(p), dir: '/h/handoffs',
    onOwnTurn: () => {}, hasQueued, baseOf: () => base, isMarked, store, languageOf: () => language,
  });
  const row = (status, over = {}) => ({ sessionId: 's1', pane: 'w1:p1', status, title: 'Ma session', lastActivityAt: new Date(clock - 300_000).toISOString(), ...over });
  return { ac, sent, keys, settings, ctx, files, row, screen, advance: (ms) => (clock += ms) };
}

test('a session Claudar did not launch is never compacted on Claudar\'s own initiative', async () => {
  const { ac, sent, row } = setup({ used: 400_000, isMarked: () => false });
  await ac.tick([row('idle')]);
  assert.equal(await ac.compactIfCold(row('idle', { lastActivityAt: new Date(T0 - 2 * 3_600_000).toISOString() })), false);
  assert.equal(sent.length, 0);
  assert.deepEqual(ac.state([row('idle')]).outside, ['s1']);
});

test('the developer\'s button still compacts a session Claudar did not launch', async () => {
  const { ac, sent, row } = setup({ isMarked: () => false });
  await ac.now('s1', [row('idle')]);
  await ac.tick([row('working')]);
  await ac.tick([row('done')]);
  assert.equal(sent.length, 2);
  assert.match(sent[1][1], /^\/compact /);
});

test('at rest past the threshold: a handoff note first, then /compact once that turn ends', async () => {
  const { ac, sent, files, row, ctx } = setup();
  await ac.tick([row('idle')]);
  assert.equal(sent.length, 1);
  const path = notePathOf('/h/handoffs', 's1', 'Ma session', T0);
  assert.match(sent[0][1], new RegExp(path.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')));
  await ac.tick([row('working')]);
  files.add(path);
  await ac.tick([row('done')]);
  assert.equal(sent.length, 2);
  assert.match(sent[1][1], /^\/compact .*handoffs/);
  await ac.tick([row('idle')]);
  assert.equal(sent.length, 2, 'nothing more while /compact has not run');
  await ac.tick([row('working')]);
  ctx.s1.used = 135_000;
  await ac.tick([row('idle')]);
  assert.equal(sent.length, 3);
  assert.match(sent[2][1], /reprends/, 'the session is told to pick its work back up');
  assert.ok(sent[2][1].includes(path), 'from the note');
  await ac.tick([row('working')]);
  await ac.tick([row('idle', { lastActivityAt: new Date(T0 + 1).toISOString() })]);
  ctx.s1.used = 270_000;
  await ac.tick([row('idle')]);
  assert.equal(sent.length, 4, 'armed again after the compaction');
  assert.match(sent[3][1], /point de reprise/);
});

test('no resume over a draft, when a message waits for the session, or after a cold compaction', async () => {
  const run = async (s, afterCompact) => {
    await s.ac.tick([s.row('idle')]);
    await s.ac.tick([s.row('working')]);
    await s.ac.tick([s.row('done')]);
    await s.ac.tick([s.row('working')]);
    s.ctx.s1.used = 135_000;
    await afterCompact(s);
  };
  const plain = setup();
  await run(plain, async (s) => {
    await s.ac.tick([s.row('idle')]);
    assert.equal(s.sent.length, 3);
  });
  const queued = setup({ hasQueued: () => true });
  await run(queued, async (s) => { await s.ac.tick([s.row('idle')]); });
  assert.equal(queued.sent.length, 2, 'the queued message is the next turn');
  const draft = setup();
  await run(draft, async (s) => { s.screen.value = DRAFT; await s.ac.tick([s.row('idle')]); });
  assert.equal(draft.sent.length, 2, 'never over a draft');
  const cold = setup({ used: 400_000 });
  assert.equal(await cold.ac.compactIfCold(cold.row('idle', { lastActivityAt: new Date(T0 - 7_200_000).toISOString() })), true);
  await cold.ac.tick([cold.row('working')]);
  await cold.ac.tick([cold.row('idle')]);
  await cold.ac.tick([cold.row('working')]);
  cold.ctx.s1.used = 135_000;
  await cold.ac.tick([cold.row('idle')]);
  assert.equal(cold.sent.length, 2, 'the message that woke it is what comes next');
});

test('never blocked, recently active, typed into, unattended, below the threshold or switched off', async () => {
  for (const [label, s, r] of [
    ['blocked', setup(), (x) => x.row('blocked')],
    ['recent, with a delay chosen', (() => { const s = setup(); s.ac.configure({ idleMs: 120_000 }); return s; })(), (x) => x.row('idle', { lastActivityAt: new Date(T0 - 10_000).toISOString() })],
    ['draft', setup({ screen: DRAFT }), (x) => x.row('idle')],
    ['unattended', setup(), (x) => x.row('idle', { unattended: true })],
    ['below', setup({ used: 200_000 }), (x) => x.row('idle')],
  ]) {
    await s.ac.tick([r(s)]);
    assert.equal(s.sent.length, 0, label);
  }
  const off = setup();
  off.ac.configure({ isOn: false });
  await off.ac.tick([off.row('idle')]);
  assert.equal(off.sent.length, 0, 'globally off');
  const one = setup();
  one.ac.configure({ sessions: { s1: false } });
  await one.ac.tick([one.row('idle')]);
  assert.equal(one.sent.length, 0, 'off for that session');
});

test('Compacter maintenant runs the same two steps below the threshold, and a missing note still compacts', async () => {
  const { ac, sent, row } = setup({ used: 120_000 });
  await ac.now('s1', [row('idle', { lastActivityAt: new Date(T0).toISOString() })]);
  assert.equal(sent.length, 1);
  await ac.tick([row('working')]);
  await ac.tick([row('idle')]);
  assert.match(sent[1][1], /^\/compact /);
});

test('a note turn shorter than a tick is still followed by /compact', async () => {
  const { ac, sent, row, advance } = setup();
  await ac.tick([row('idle')]);
  advance(15_000);
  await ac.tick([row('idle', { lastActivityAt: new Date(T0 + 6_000).toISOString() })]);
  assert.match(sent[1]?.[1] ?? '', /^\/compact /);
});

test('the threshold is in tokens: a percent saved by an older claudar falls back to the default', () => {
  const settings = { threshold: 70 };
  const ac = createAutoCompact({ herdr: {}, contextOf: () => null, settings, save: () => {}, exists: () => false });
  assert.equal(ac.state().thresholdTokens, 250_000);
  assert.equal(ac.state().threshold, undefined);
  assert.equal(ac.configure({ thresholdTokens: 90_000 }).thresholdTokens, 150_000);
  assert.equal(ac.configure({ thresholdTokens: 2_000_000 }).thresholdTokens, 900_000);
});

test('a second click while the note is asked for is refused, and a note turn that never ran does not compact', async () => {
  const { ac, sent, row, advance } = setup({ used: 120_000 });
  await ac.now('s1', [row('idle')]);
  await assert.rejects(ac.now('s1', [row('idle')]), { code: 'in_progress' });
  assert.equal(sent.length, 1);
  advance(16 * 60_000);
  await ac.tick([row('idle', { lastActivityAt: new Date(Date.parse('2026-12-09T15:00:00Z') - 300_000).toISOString() })]);
  assert.equal(sent.length, 1, 'no /compact without the note turn');
});

test('the turn just ended: the note goes out at once, and the session keeps the status it had until someone works in it again', async () => {
  const { ac, sent, row, advance } = setup();
  const ended = row('done', { lastActivityAt: new Date(Date.parse('2026-12-09T15:00:00Z')).toISOString() });
  await ac.tick([{ ...ended, lastActivityAt: new Date().toISOString() }].map((r) => ({ ...r, lastActivityAt: ended.lastActivityAt })));
  assert.equal(sent.length, 1, 'no idle wait by default');
  const before = ended.lastActivityAt;
  const shown = (r) => ac.present(r);
  assert.deepEqual([shown(row('working')).status, shown(row('working')).compacting], ['done', 'note']);
  assert.equal(ac.isBusy('s1'), true);
  advance(30_000);
  await ac.tick([row('working', { lastActivityAt: new Date(Date.parse(before) + 20_000).toISOString() })]);
  await ac.tick([row('idle', { lastActivityAt: new Date(Date.parse(before) + 25_000).toISOString() })]);
  assert.match(sent[1][1], /^\/compact /);
  assert.equal(shown(row('working')).status, 'done');
  advance(30_000);
  const afterCompact = new Date(Date.parse(before) + 50_000).toISOString();
  await ac.tick([row('working', { lastActivityAt: afterCompact })]);
  await ac.tick([row('idle', { lastActivityAt: afterCompact })]);
  assert.equal(ac.isBusy('s1'), false);
  assert.match(sent[2][1], /reprends/);
  assert.equal(shown(row('working', { lastActivityAt: afterCompact })).status, 'working', 'the resumed work is shown as it is');
  await ac.tick([row('working', { lastActivityAt: afterCompact })]);
  assert.equal(shown(row('working')).status, 'working', 'a real turn shows as itself');
});

test('cold cache: a message to a session idle past the cache lifetime and past the cold threshold compacts first', async () => {
  const { ac, sent, row } = setup({ used: 180_000 });
  const cold = row('idle', { lastActivityAt: new Date(T0 - 61 * 60_000).toISOString() });
  assert.equal(await ac.compactIfCold(cold), true);
  assert.equal(sent.length, 1);
  assert.match(sent[0][1], /point de reprise/);
  assert.equal(ac.isBusy('s1'), true, 'the message waits in the outbox until the compaction settles');
});

test('cold cache: never when warm, below the cold threshold, switched off, typed into, working, unattended or already compacting', async () => {
  const coldAt = new Date(T0 - 61 * 60_000).toISOString();
  for (const [label, s, r] of [
    ['warm', setup({ used: 180_000 }), (x) => x.row('idle', { lastActivityAt: new Date(T0 - 30 * 60_000).toISOString() })],
    ['below', setup({ used: 140_000 }), (x) => x.row('idle', { lastActivityAt: coldAt })],
    ['off', (() => { const s = setup({ used: 180_000 }); s.ac.configure({ cold: { isOn: false } }); return s; })(), (x) => x.row('idle', { lastActivityAt: coldAt })],
    ['draft', setup({ used: 180_000, screen: DRAFT }), (x) => x.row('idle', { lastActivityAt: coldAt })],
    ['working', setup({ used: 180_000 }), (x) => x.row('working', { lastActivityAt: coldAt })],
    ['unattended', setup({ used: 180_000 }), (x) => x.row('idle', { lastActivityAt: coldAt, unattended: true })],
    ['session off', (() => { const s = setup({ used: 180_000 }); s.ac.configure({ sessions: { s1: false } }); return s; })(), (x) => x.row('idle', { lastActivityAt: coldAt })],
  ]) {
    assert.equal(await s.ac.compactIfCold(r(s)), false, label);
    assert.equal(s.sent.length, 0, label);
  }
});

test('cold cache settings: on by default at 150k and one hour, threshold clamped, lifetime among the choices', () => {
  const { ac } = setup();
  assert.deepEqual(ac.state().cold, { isOn: true, thresholdTokens: 150_000, ttlMs: 3_600_000 });
  assert.equal(ac.configure({ cold: { thresholdTokens: 10_000 } }).cold.thresholdTokens, 120_000);
  assert.equal(ac.configure({ cold: { ttlMs: 300_000 } }).cold.ttlMs, 300_000);
  assert.equal(ac.configure({ cold: { ttlMs: 42 } }).cold.ttlMs, 300_000);
});

test('a session on a 400k window is compacted before Claude Code does it near 367k; a 1M one waits for the threshold', async () => {
  const narrow = setup({ used: 330_000 });
  narrow.ctx.s1.compactWindow = 400_000;
  narrow.ac.configure({ thresholdTokens: 550_000 });
  await narrow.ac.tick([narrow.row('idle')]);
  assert.equal(narrow.sent.length, 1);

  const wide = setup({ used: 330_000 });
  wide.ctx.s1.compactWindow = 1_000_000;
  wide.ac.configure({ thresholdTokens: 550_000 });
  await wide.ac.tick([wide.row('idle')]);
  assert.equal(wide.sent.length, 0);
  wide.ctx.s1.used = 560_000;
  await wide.ac.tick([wide.row('idle')]);
  assert.equal(wide.sent.length, 1);
});

test('the handoff note goes into the session’s project, under .claudar, and falls back when the cwd is unknown', async () => {
  const { projectNoteDir } = await import('../server/autocompact.mjs');
  assert.equal(projectNoteDir('/repo/src', { gitRoot: () => '/repo' }), '/repo/.claudar/handoffs');
  assert.equal(projectNoteDir('/plain', { gitRoot: () => null }), '/plain/.claudar/handoffs');
  assert.equal(projectNoteDir(null), null);
  const sent = [];
  const ac = createAutoCompact({
    herdr: { read: async () => EMPTY, prompt: async (pane, text) => sent.push(text) },
    contextOf: () => ({ used: 260_000 }), settings: {}, save: () => {}, now: () => T0, exists: () => false, dir: '/h/handoffs', isMarked: () => true,
    dirOf: (row) => (row.cwd ? `${row.cwd}/.claudar/handoffs` : null),
  });
  const row = (sessionId, cwd) => ({ sessionId, pane: `w1:${sessionId}`, status: 'idle', title: 'Ma session', cwd, lastActivityAt: new Date(T0 - 300_000).toISOString() });
  await ac.tick([row('s1', '/repo'), row('s2', null)]);
  assert.match(sent[0], /\/repo\/\.claudar\/handoffs\/2026-12-09-ma-session-s1\.md/);
  assert.match(sent[1], /\/h\/handoffs\/2026-12-09-ma-session-s2\.md/);
});

test('no compaction that would barely shrink the context: the gain over what a compaction leaves must reach the minimum', async () => {
  const coldAt = new Date(T0 - 61 * 60_000).toISOString();
  // The screenshot's case: 157k in context, a 140k base; a compaction would leave about 155k.
  const near = setup({ used: 157_000, base: { base: 140_000, floor: null } });
  await near.ac.tick([near.row('idle')]);
  assert.equal(near.sent.length, 0, 'warm, under the threshold anyway');
  assert.equal(await near.ac.compactIfCold(near.row('idle', { lastActivityAt: coldAt })), false, 'cold, 2k to gain');
  // The floor the last compaction left is a better guess than the base.
  const floored = setup({ used: 260_000, base: { base: 120_000, floor: 230_000 } });
  await floored.ac.tick([floored.row('idle')]);
  assert.equal(floored.sent.length, 0, '30k to gain over the last floor');
  const worth = setup({ used: 260_000, base: { base: 120_000, floor: null } });
  await worth.ac.tick([worth.row('idle')]);
  assert.equal(worth.sent.length, 1, '125k to gain');
  assert.equal(worth.ac.state().minGainTokens, 50_000);
  assert.equal(worth.ac.configure({ minGainTokens: 1_000 }).minGainTokens, 10_000);
  assert.equal(worth.ac.gainOf('s1', 260_000), 125_000);
});

test('a compaction under way is picked up after a restart', async () => {
  const store = {};
  const first = setup({ store });
  await first.ac.tick([first.row('idle')]);
  const second = setup({ store: JSON.parse(JSON.stringify(store)) });
  await second.ac.tick([second.row('working')]);
  await second.ac.tick([second.row('done')]);
  assert.match(second.sent.at(-1)[1], /^\/compact /);
});

test('a question left pending survives the compaction: noted word for word, then asked again', () => {
  assert.match(notePrompt('/h/note.md', 200_000), /question à laquelle tu attends ma réponse, mot pour mot/);
  const resume = resumePrompt('/h/note.md');
  assert.match(resume, /Si tu attendais ma réponse[^.]*repose-moi ta question en entier/);
  assert.match(resume, /Seulement si tout était fini, réponds « Rien en cours, j'attends ta suite\. »/);
});

const notePath = () => notePathOf('/h/handoffs', 's1', 'Ma session', T0);

test('past the threshold mid-turn: the note is asked without waiting, then /compact, then the work resumes', async () => {
  const { ac, sent, keys, files, row, ctx } = setup();
  await ac.tick([row('working')]);
  assert.match(sent[0][1], /sans attendre la fin de ton travail/);
  assert.equal(ac.isBusy('s1'), true, 'what the developer sends waits');
  await ac.tick([row('working')]);
  assert.equal(sent.length, 1, 'still writing');
  files.add(notePath());
  await ac.tick([row('done')]);
  assert.match(sent[1][1], /^\/compact /);
  await ac.tick([row('working')]);
  ctx.s1.used = 120_000;
  await ac.tick([row('idle')]);
  assert.match(sent[2][1], /reprends/);
  assert.deepEqual(keys, [], 'a session that stops by itself is never interrupted');
});

test('mid-turn, a moment at rest before the note exists does not compact', async () => {
  const { ac, sent, files, row, advance } = setup();
  await ac.tick([row('working')]);
  await ac.tick([row('idle')]);
  assert.equal(sent.length, 1);
  advance(15_000);
  await ac.tick([row('working')]);
  files.add(notePath());
  await ac.tick([row('idle')]);
  assert.match(sent[1][1], /^\/compact /);
});

test('mid-turn, a session that never writes the note is compacted once at rest past the grace', async () => {
  const { ac, sent, row, advance } = setup();
  await ac.tick([row('working')]);
  advance(3 * 60_000);
  await ac.tick([row('idle')]);
  assert.match(sent[1][1], /^\/compact /);
});

test('a session that wrote its note and works on is interrupted once, never before the note', async () => {
  const { ac, keys, files, row, advance } = setup();
  await ac.tick([row('working')]);
  advance(4 * 60_000);
  await ac.tick([row('working')]);
  assert.deepEqual(keys, [], 'the request may still be waiting behind a long tool call');
  files.add(notePath());
  await ac.tick([row('working')]);
  await ac.tick([row('working')]);
  assert.deepEqual(keys, [['Escape']]);
});

test('no mid-turn request over a draft', async () => {
  const { ac, sent, row } = setup({ screen: DRAFT });
  await ac.tick([row('working')]);
  assert.equal(sent.length, 0);
});

test('the resume stays owed until it is sent: a draft, then a queued message, only delay it', async () => {
  let isQueued = false;
  const { ac, sent, screen, row, ctx } = setup({ hasQueued: () => isQueued });
  await ac.tick([row('idle')]);
  await ac.tick([row('working')]);
  await ac.tick([row('done')]);
  await ac.tick([row('working')]);
  ctx.s1.used = 120_000;
  screen.value = DRAFT;
  await ac.tick([row('idle')]);
  screen.value = EMPTY;
  isQueued = true;
  await ac.tick([row('idle')]);
  await ac.tick([row('working')]);
  assert.equal(sent.length, 2);
  isQueued = false;
  await ac.tick([row('idle')]);
  assert.match(sent[2][1], /reprends/);
  await ac.tick([row('idle')]);
  assert.equal(sent.length, 3, 'sent once');
});

test('Compacter maintenant works on a working session, not on one waiting for an answer', async () => {
  const { ac, sent, row } = setup({ used: 120_000 });
  await assert.rejects(ac.now('s1', [row('blocked')]), { code: 'not_at_rest' });
  await ac.now('s1', [row('working')]);
  assert.equal(sent[0][1], midTurnNotePrompt(notePath(), 120_000));
});

test('a live session whose status line says it is not Claudar\'s is shown as outside, one never read is not', () => {
  const make = (isMarked, hasReading) => createAutoCompact({ herdr: {}, contextOf: () => null, settings: { isOn: true, sessions: {}, cold: {} }, save() {}, exists: () => false, isMarked, hasReading });
  const live = { sessionId: 's1', pane: 'w1:p1', status: 'idle' };
  assert.equal(make(() => false, () => true).present(live).isOutside, true);
  assert.equal(make(() => true, () => true).present(live).isOutside, undefined);
  assert.equal(make(() => false, () => false).present(live).isOutside, undefined);
  assert.equal(make(() => false, () => true).present({ ...live, pane: null }).isOutside, undefined);
});

function healSetup({ isHealingOutside = true, screen = EMPTY, readingPane = 'w1:p1' } = {}) {
  let clock = T0;
  const marked = new Set();
  const reopened = [];
  const settings = { isHealingOutside };
  const ac = createAutoCompact({
    herdr: { read: async () => screen, prompt: async () => {}, sendKeys: async () => {} },
    contextOf: () => null, settings, save: () => {}, now: () => clock, exists: () => false, dir: '/h/handoffs', onOwnTurn: () => {},
    isMarked: (id) => marked.has(id), hasReading: () => true, readingPaneOf: () => readingPane, reopen: async (row) => { reopened.push(row.sessionId); },
  });
  const row = (status, over = {}) => ({ sessionId: 's1', pane: 'w1:p1', status, lastActivityAt: new Date(clock - 300_000).toISOString(), ...over });
  return { ac, marked, reopened, settings, row, advance: (ms) => (clock += ms) };
}

test('a session Claudar once launched that comes back outside is reopened through Claudar once it has rested', async () => {
  const { ac, marked, reopened, row, advance } = healSetup();
  marked.add('s1');
  await ac.tick([row('idle')]);
  assert.deepEqual(reopened, [], 'marked: nothing to do');
  marked.delete('s1');
  await ac.tick([row('working')]);
  await ac.tick([row('idle', { lastActivityAt: new Date(T0 - 5_000).toISOString() })]);
  assert.deepEqual(reopened, [], 'just worked: left alone');
  await ac.tick([row('idle')]);
  assert.deepEqual(reopened, ['s1']);
  advance(60_000);
  await ac.tick([row('idle')]);
  assert.deepEqual(reopened, ['s1'], 'not tried again at once');
});

test('a session never marked, or the setting off, is never reopened', async () => {
  const never = healSetup();
  await never.ac.tick([never.row('idle')]);
  assert.deepEqual(never.reopened, []);
  const off = healSetup({ isHealingOutside: false });
  off.marked.add('s1');
  await off.ac.tick([off.row('idle')]);
  off.marked.delete('s1');
  await off.ac.tick([off.row('idle')]);
  assert.deepEqual(off.reopened, []);
});

test('the page learns whether outside sessions are reopened on their own', () => {
  assert.equal(healSetup().ac.state([]).isHealingOutside, true);
  assert.equal(healSetup().ac.configure({ isHealingOutside: false }).isHealingOutside, false);
  assert.equal('known' in healSetup().ac.state([]), false);
});

test('a session with text typed in its prompt is not closed to be reopened', async () => {
  const { ac, marked, reopened, row } = healSetup({ screen: DRAFT });
  marked.add('s1');
  await ac.tick([row('idle')]);
  marked.delete('s1');
  await ac.tick([row('idle')]);
  assert.deepEqual(reopened, []);
});

test('a reading made in another terminal than the session\'s own never gets it reopened', async () => {
  for (const readingPane of ['w9:p9', null]) {
    const { ac, marked, reopened, row } = healSetup({ readingPane });
    marked.add('s1');
    await ac.tick([row('idle')]);
    marked.delete('s1');
    await ac.tick([row('idle')]);
    assert.deepEqual(reopened, [], String(readingPane));
  }
});

test('every message typed into the session is in the interface language and says whose language to answer in', async () => {
  for (const [language, word] of [['fr', /Réponds dans la langue de mes messages/], ['en', /Answer in the language of my messages/]]) {
    const { ac, sent, row, files, advance } = setup({ language });
    await ac.tick([row('idle')]);
    assert.match(sent[0][1], word);
    sent.length = 0;
    files.add(notePathOf('/h/handoffs', 's1', 'Ma session', T0));
    await ac.tick([row('working')]);
    advance(1000);
    await ac.tick([row('done')]);
    assert.match(sent.at(-1)[1], language === 'en' ? /^\/compact Keep the path .* answer in the language of my messages/ : /^\/compact Garde le chemin .* répondre dans la langue de mes messages/);
  }
  assert.match(resumePrompt('/h/n.md', 'en'), /Compaction done\..*Answer in the language of my messages/);
  assert.match(midTurnNotePrompt('/h/n.md', 120_000, 'en'), /I am compacting now.*Answer in the language of my messages/);
  assert.equal(notePrompt('/h/n.md', 120_000), notePrompt('/h/n.md', 120_000, 'fr'));
  assert.match(compactCommand('/h/n.md', 'xx'), /^\/compact Garde/, 'an unknown language falls back to French');
});
