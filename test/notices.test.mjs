import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanNoticeSettings, createNotices, createSessionNotices, gistOf, sessionNoticeText } from '../server/notices.mjs';

function sessions({ isChild } = {}) {
  let clock = 0;
  const told = [];
  const notices = createSessionNotices({ announce: ({ sessionId, status }) => told.push(`${sessionId} ${status}`), isChild, now: () => clock });
  const row = (status, more = {}) => ({ sessionId: 's1', title: 'One', status, ...more });
  return {
    notices, told, row,
    at(seconds, ...rows) { clock = seconds * 1000; notices.observe(rows.map((one) => (typeof one === 'string' ? row(one) : one))); },
  };
}

test('a finished turn is told once it holds, and once', () => {
  const s = sessions();
  s.at(0, 'working'); s.at(10, 'idle'); s.at(11, 'idle');
  assert.deepEqual(s.told, []);
  s.at(13, 'idle'); s.at(14, 'done'); s.at(30, 'idle');
  assert.deepEqual(s.told, ['s1 finished']);
});

test('a session that starts again at once has not finished', () => {
  const s = sessions();
  s.at(0, 'working'); s.at(10, 'idle'); s.at(11, 'working'); s.at(20, 'working');
  assert.deepEqual(s.told, []);
});

test('a session that asks is told, after its background work or not', () => {
  const s = sessions();
  s.at(0, 'working'); s.at(10, 'blocked'); s.at(11, 'blocked'); s.at(12, 'blocked'); s.at(20, 'working');
  assert.deepEqual(s.told, ['s1 blocked']);
  const waiting = s.row('idle', { waitingOn: [{ id: 'b1' }] });
  s.at(30, waiting); s.at(40, waiting);
  assert.deepEqual(s.told, ['s1 blocked']);
  s.at(41, 'idle');
  assert.deepEqual(s.told, ['s1 blocked', 's1 finished']);
});

test('what was there when Claudar started is not news, and a closed session tells nothing', () => {
  const s = sessions();
  s.at(0, 'blocked'); s.at(10, 'blocked');
  s.at(11, 'working'); s.at(12, 'idle'); s.at(13); s.at(20, 'idle'); s.at(30, 'idle');
  assert.deepEqual(s.told, []);
});

test('a turn Claudar starts itself is not told, the next one is', () => {
  const s = sessions();
  s.at(0, 'idle'); s.notices.ownTurn('s1'); s.at(1, 'working'); s.at(3, 'idle'); s.at(10, 'idle');
  assert.deepEqual(s.told, []);
  s.at(60, 'working'); s.at(70, 'idle'); s.at(80, 'idle');
  assert.deepEqual(s.told, ['s1 finished']);
});

test('a starting or compacting session says nothing of its work', () => {
  const s = sessions();
  s.at(0, 'working'); s.at(5, 'compacting'); s.at(15, 'unknown'); s.at(20, 'working');
  assert.deepEqual(s.told, []);
});

test('of a sub-session, only a permission is the developer’s', () => {
  const s = sessions({ isChild: () => true });
  s.at(0, 'working'); s.at(10, 'idle'); s.at(20, 'idle'); s.at(21, 'working');
  const asking = s.row('blocked', { hasPendingQuestion: true });
  s.at(30, asking); s.at(40, asking); s.at(41, 'working');
  assert.deepEqual(s.told, []);
  s.at(50, 'blocked'); s.at(52, 'blocked');
  assert.deepEqual(s.told, ['s1 blocked']);
});

function center(saved) {
  const [state, sent] = [{ notices: saved }, []];
  let saves = 0;
  const notices = createNotices({ state, save: () => { saves += 1; }, broadcast: (event, data) => sent.push({ event, ...data }), textOf: (id, status) => `${id} says ${status}` });
  return { notices, sent, state, saves: () => saves };
}

test('everything is on until switched off, and an unknown setting is dropped', () => {
  const { notices, saves } = center();
  assert.deepEqual(notices.settings(), { isInPage: true, isOnDesktop: true, isBlocked: true, isFinished: true, mutedAddons: [], senders: [] });
  assert.deepEqual(notices.configure({ isFinished: false, senders: ['x1'], other: 1, mutedAddons: ['ok', '../no', 3, 'ok'] }), { isInPage: true, isOnDesktop: true, isBlocked: true, isFinished: false, mutedAddons: ['ok'], senders: [] });
  assert.equal(saves(), 1);
  assert.deepEqual(cleanNoticeSettings('junk').mutedAddons, []);
});

test('a switch keeps its kind of notice silent, and both places off silence all', () => {
  const { notices, sent } = center({ isFinished: false });
  notices.ofSession({ sessionId: 's1', title: 'One', status: 'finished' });
  notices.ofSession({ sessionId: 's1', title: 'One', status: 'blocked' });
  assert.deepEqual(sent.map(({ event, title, text, sessionId, status }) => [event, title, text, sessionId, status]), [['notify', 'One attend ta réponse', 's1 says blocked', 's1', 'blocked']]);
  notices.configure({ isInPage: false, isOnDesktop: false });
  notices.ofSession({ sessionId: 's1', title: 'One', status: 'blocked' });
  assert.equal(sent.length, 1);
});

test('an addon’s notice names it and carries its data; a muted one is known and silent', () => {
  const { notices, sent, saves } = center({ mutedAddons: ['quiet'] });
  notices.ofAddon('builds', { title: 'Failed', text: 'x'.repeat(400), data: { id: 1 }, tag: 'main', status: 'blocked', addon: 'other' });
  notices.ofAddon('builds', { title: 'Again' });
  notices.ofAddon('quiet', { title: 'No' });
  assert.equal(sent.length, 2);
  const { addon, data, tag, text, status, isInPage } = sent[0];
  assert.deepEqual([addon, data, tag, text.length, status, isInPage], ['builds', { id: 1 }, 'main', 300, undefined, true]);
  assert.notEqual(sent[0].id, sent[1].id);
  assert.deepEqual([notices.settings().senders, saves()], [['builds', 'quiet'], 2]);
});

test('a session’s notice names it, however long its name', () => {
  const { notices, sent } = center();
  notices.ofSession({ sessionId: 's1', title: 'x'.repeat(200), status: 'finished' });
  notices.ofSession({ sessionId: 's1', title: null, status: 'finished' });
  assert.match(sent[0].title, /^x{79}… a terminé$/);
  assert.equal(sent[1].title, 'Une session a terminé');
});

test('a reply is told by how it starts, or by the question it ends on', () => {
  assert.equal(gistOf('## The **build** is `green`\n\n- one\n- two'), 'The build is green');
  assert.equal(gistOf('Two ways.\n\n1. Merge\n2. Wait\n\n> **Which one do you want?**'), 'Which one do you want?');
  assert.equal(gistOf('```js\nconst a = 1;\n```\n---\nSee [the page](https://example.com/a).'), 'See the page.');
  assert.equal(gistOf('Renamed snake_case_name'), 'Renamed snake_case_name');
  assert.equal(gistOf(null), '');
});

test('a notice says the question, the permission or the last reply', () => {
  const entries = [{ kind: 'reply', text: 'Earlier' }, { kind: 'question', questions: [{ text: 'Which base?' }, { text: 'Which name?' }] }];
  const menu = { kind: 'permission', detail: ['Bash command', 'rm -r build'], question: 'Do you want to proceed?' };
  assert.equal(sessionNoticeText({ status: 'blocked', entries, menu, hasPendingQuestion: true }), 'Which base?\nWhich name?');
  assert.equal(sessionNoticeText({ status: 'blocked', entries, menu }), 'Bash command\nrm -r build\nDo you want to proceed?');
  assert.equal(sessionNoticeText({ status: 'blocked' }), '');
  assert.equal(sessionNoticeText({ status: 'finished', entries }), 'Earlier');
  assert.equal(sessionNoticeText({ status: 'finished', entries: [...entries, { kind: 'prompt', text: 'Go' }] }), '');
});
