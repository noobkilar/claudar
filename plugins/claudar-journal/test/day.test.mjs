import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDay } from '../src/day.mjs';

const TZ = 'America/Toronto';
const DAY = '2026-10-22';
const S = 'aaaaaaaa-0000-0000-0000-000000000001';
// Toronto is UTC-4 on this day: 09:00 local is 13:00Z.
const z = (hhmm) => `${DAY}T${hhmm}:00Z`;
const block = (start, end, extra = {}) => {
  const activeMs = Date.parse(z(end)) - Date.parse(z(start));
  return { id: `${S}~${z(start)}`, start: z(start), end: z(end), activeMs, activeMinutes: activeMs / 60000, repo: 'api', branch: 'stories/ABC-1-x', ticket: 'ABC-1', ticketSource: 'branch', ...extra };
};
const lanesOf = (...blocks) => [{ session: S, repo: 'api', blocks }];
const build = (over = {}) => buildDay({ day: DAY, lanes: [], digests: {}, commits: [], plans: [], statuses: {}, answers: [], timeZone: TZ, ...over });

test('a stretch of 30 minutes or more with no active block is a hole, in local time', () => {
  const model = build({ lanes: lanesOf(block('13:00', '15:50'), block('17:00', '21:00')) });
  assert.deepEqual(model.holes.map((h) => h.id), [`${DAY}~11:50`]);
  assert.equal(model.holes[0].start, z('15:50'));
  assert.equal(model.holes[0].end, z('17:00'));
});

test('a 20-minute stretch is not a hole', () => {
  assert.deepEqual(build({ lanes: lanesOf(block('13:00', '15:50'), block('16:10', '18:00')) }).holes, []);
});

test('a hole covered by another lane is not a hole', () => {
  const other = { session: 'other', repo: 'spa', blocks: [block('15:40', '17:10', { id: 'other~x' })] };
  assert.deepEqual(build({ lanes: [...lanesOf(block('13:00', '15:50'), block('17:00', '21:00')), other] }).holes, []);
});

test('a hole is suggested the label given before at the same hours', () => {
  const answers = [{ day: '2026-10-21', target: 'hole:2026-10-21~12:00', kind: 'label', value: 'dîner' }];
  const model = build({ lanes: lanesOf(block('13:00', '15:50'), block('17:00', '21:00')), answers });
  assert.equal(model.holes[0].suggestion, 'dîner');
  assert.equal(model.holes[0].answer, null);
});

test("a hole's own answer is carried", () => {
  const answers = [{ day: DAY, target: `hole:${DAY}~11:50`, kind: 'label', value: 'réunion' }];
  const model = build({ lanes: lanesOf(block('13:00', '15:50'), block('17:00', '21:00')), answers });
  assert.deepEqual(model.holes[0].answer, { kind: 'label', value: 'réunion' });
});

test('a block shows the status in force at its end', () => {
  const statuses = { 'ABC-1': { transitions: [{ from: 'Nouveau', to: 'In Development', at: z('14:00') }, { from: 'In Development', to: 'Waiting Release', at: z('19:00') }], current: 'Waiting Release', fetchedAt: z('23:00') } };
  const [early, late, before] = build({ lanes: lanesOf(block('13:30', '16:00'), block('19:30', '20:00'), block('13:00', '13:20')), statuses }).lanes[0].blocks;
  assert.deepEqual(early.status, { name: 'In Development', at: z('14:00'), approximate: false });
  assert.equal(late.status.name, 'Waiting Release');
  assert.deepEqual(before.status, { name: 'Nouveau', at: null, approximate: false });
});

test('a ticket with no changelog shows its current status, marked approximate', () => {
  const statuses = { 'ABC-1': { transitions: [], current: 'In Code Review', fetchedAt: z('23:00') } };
  assert.deepEqual(build({ lanes: lanesOf(block('13:00', '14:00')), statuses }).lanes[0].blocks[0].status, { name: 'In Code Review', at: null, approximate: true });
});

test('a ticket never fetched has no status', () => {
  assert.equal(build({ lanes: lanesOf(block('13:00', '14:00')) }).lanes[0].blocks[0].status, null);
});

test('an attachment survives a block boundary that moved', () => {
  const answers = [{ day: DAY, target: `block:${S}~${z('13:00')}`, kind: 'ticket', value: 'ABC-42' }];
  const moved = block('12:58', '14:00', { ticket: null, ticketSource: null });
  const [b] = build({ lanes: lanesOf(moved), answers }).lanes[0].blocks;
  assert.equal(b.ticket, 'ABC-42');
  assert.equal(b.ticketSource, 'answer');
});

test("a commit lands on the block of the session that ran it, and the session's skills on its blocks", () => {
  const commits = [{ repo: '/home/dev/api', sha: 'abc1234', at: '2026-10-22T09:30:05-04:00', subject: '[STORY] #ABC-1', ticket: 'ABC-1', isMerge: false }];
  const digests = { [S]: { skills: ['superpowers:writing-plans'], commits: [{ at: z('13:30'), command: 'git commit -m x' }] } };
  const [b] = build({ lanes: lanesOf(block('13:00', '14:00')), commits, digests }).lanes[0].blocks;
  assert.deepEqual(b.commits, [{ sha: 'abc1234', subject: '[STORY] #ABC-1', merged: false, repo: '/home/dev/api' }]);
  assert.deepEqual(b.skills, ['superpowers:writing-plans']);
});

test('a commit another session of the same repo ran does not land on this block', () => {
  const commits = [{ repo: '/home/dev/api', sha: 'abc1234', at: '2026-10-22T09:30:05-04:00', subject: 'x', ticket: null, isMerge: false }];
  const other = { session: 'other', repo: 'api', blocks: [block('13:00', '14:00', { id: 'other~x' })] };
  const digests = { [S]: { skills: [], commits: [] }, other: { skills: [], commits: [{ at: z('13:30'), command: 'git commit -m x' }] } };
  const model = build({ lanes: [...lanesOf(block('13:00', '14:00')), other], commits, digests });
  assert.deepEqual(model.lanes[0].blocks[0].commits, []);
  assert.equal(model.lanes[1].blocks[0].commits.length, 1);
  assert.deepEqual(model.unattachedCommits, []);
});

test('totals per ticket, the window, and the plans', () => {
  const plans = [{ doc: '/x/plan.md', checked: 3, total: 7 }];
  const model = build({ lanes: lanesOf(block('13:00', '13:30'), block('14:00', '14:20', { ticket: null, ticketSource: null })), plans });
  assert.deepEqual(model.totals, [{ ticket: 'ABC-1', activeMinutes: 30, sessions: 1 }, { ticket: null, activeMinutes: 20, sessions: 1 }]);
  assert.deepEqual(model.window, { start: z('13:00'), end: z('14:20') });
  assert.deepEqual(model.plans, plans);
  assert.equal(model.statusesFetchedAt, null);
});

test('an answer at the start of a block does not re-ticket the block before it', () => {
  const answers = [{ day: DAY, target: `block:${S}~${z('13:30')}`, kind: 'ticket', value: 'ABC-9' }];
  const before = block('13:00', '13:30');
  const after = block('13:30', '14:00', { id: `${S}~${z('13:30')}`, ticket: null, ticketSource: null });
  const blocks = build({ lanes: lanesOf(before, after), answers }).lanes[0].blocks;
  assert.deepEqual(blocks.map((b) => b.ticket), ['ABC-1', 'ABC-9']);
});

test("a lane carries its session's title", () => {
  const model = build({ lanes: lanesOf(block('13:00', '14:00')), digests: { [S]: { title: 'Bugs de permissions', skills: [], commits: [] } } });
  assert.equal(model.lanes[0].title, 'Bugs de permissions');
  assert.equal(build({ lanes: lanesOf(block('13:00', '14:00')) }).lanes[0].title, null);
});

test('the model sums up each ticket of the day', () => {
  const statuses = { 'ABC-1': { title: 'Un titre', assignee: 'Dev One', current: 'Waiting Release', fetchedAt: z('23:00'),
    transitions: [{ from: 'Nouveau', to: 'In Development', at: '2026-10-21T13:00:00Z' }, { from: 'In Development', to: 'Waiting Release', at: z('15:00') }] } };
  const commits = [{ repo: '/x/api', sha: 'abc1234', at: '2026-10-22T09:30:05-04:00', subject: 'Merge ABC-1', ticket: 'ABC-1', isMerge: true }];
  const digests = { [S]: { title: 'Ma session', skills: [], commits: [{ at: z('13:30'), command: 'git merge x' }] } };
  const model = build({ lanes: lanesOf(block('13:00', '13:40'), block('16:00', '16:20')), statuses, commits, digests });
  const t = model.tickets['ABC-1'];
  assert.equal(t.title, 'Un titre');
  assert.equal(t.assignee, 'Dev One');
  assert.equal(t.current, 'Waiting Release');
  assert.equal(t.activeMinutes, 60);
  assert.deepEqual(t.sessions, [{ session: S, title: 'Ma session', activeMinutes: 60 }]);
  assert.deepEqual(t.transitionsToday, [{ from: 'In Development', to: 'Waiting Release', at: z('15:00') }]);
  assert.deepEqual(t.commits.map((c) => c.sha), ['abc1234']);
  assert.deepEqual([t.first, t.last], [z('13:00'), z('16:20')]);
});

test("a block carries what was asked and edited during it, and its ticket gathers them", () => {
  const digests = { [S]: { title: null, skills: [], commits: [],
    prompts: [{ at: z('13:10'), text: 'Corrige le cache' }, { at: z('15:00'), text: 'hors du bloc' }],
    edits: [{ at: z('13:20'), file: '/x/api/app/Cache.php' }, { at: z('13:25'), file: '/x/api/app/Cache.php' }] } };
  const model = build({ lanes: lanesOf(block('13:00', '13:40')), digests });
  const [b] = model.lanes[0].blocks;
  assert.deepEqual(b.prompts, [{ at: z('13:10'), text: 'Corrige le cache' }]);
  assert.deepEqual(b.files, ['/x/api/app/Cache.php']);
  assert.deepEqual(model.tickets['ABC-1'].prompts, [{ at: z('13:10'), text: 'Corrige le cache', session: S }]);
  assert.deepEqual(model.tickets['ABC-1'].files, ['/x/api/app/Cache.php']);
});

test('a lane says which tickets it worked on, longest first, and whether it ran on its own', () => {
  const lanes = lanesOf(block('13:00', '13:10', { ticket: 'ABC-2' }), block('13:10', '13:40'), block('14:00', '14:05', { ticket: null, ticketSource: null }));
  const titled = build({ lanes, digests: { [S]: { title: 'Ma session', skills: [], commits: [] } } }).lanes[0];
  assert.deepEqual(titled.tickets, ['ABC-1', 'ABC-2']);
  assert.equal(titled.automated, false);
  const headless = build({ lanes, digests: { [S]: { title: null, skills: [], commits: [], prompts: [{ at: z('13:00'), text: 'Identifie les participants' }] } } }).lanes[0];
  assert.equal(headless.automated, true);
  assert.equal(headless.firstPrompt, 'Identifie les participants');
});

test('an automated session does not fill a hole', () => {
  const bot = { session: 'bot', repo: 'reunion', blocks: [block('16:10', '16:40', { id: 'bot~x', ticket: null, ticketSource: null })] };
  const digests = { [S]: { title: 'Ma session', skills: [], commits: [] }, bot: { title: null, skills: [], commits: [] } };
  const model = build({ lanes: [...lanesOf(block('13:00', '15:50'), block('17:00', '21:00')), bot], digests });
  assert.deepEqual(model.holes.map((h) => h.id), [`${DAY}~11:50`]);
});

test('a session that left no transcript is grouped with the automated ones', () => {
  const model = build({ lanes: lanesOf(block('13:00', '14:00')), digests: { [S]: { found: false, title: null, skills: [], commits: [] } } });
  assert.equal(model.lanes[0].automated, true);
});

test('a lane lists the repos it worked in, longest first, without the launch directory or the home', () => {
  const lanes = lanesOf(block('13:00', '13:20', { repo: '/' }), block('13:20', '13:25', { repo: 'open-whispr' }), block('13:25', '13:55', { repo: 'acme-orchestrator' }), block('14:00', '14:40', { repo: 'dev' }));
  assert.deepEqual(build({ lanes, ignoreRepos: ['/', 'dev'] }).lanes[0].repos, ['acme-orchestrator', 'open-whispr']);
});

test("a source's events get their own lane and fill the holes they cover", () => {
  const events = [{ source: 'reunion', at: z('16:00'), end: z('16:50'), title: 'DSM', detail: 'Grace', ticket: null }];
  const model = build({ lanes: lanesOf(block('13:00', '15:50'), block('17:00', '21:00')), events });
  assert.deepEqual(model.holes, []);
  assert.equal(model.sources.length, 1);
  assert.equal(model.sources[0].source, 'reunion');
  assert.deepEqual(model.sources[0].blocks[0], { id: `reunion~${z('16:00')}`, start: z('16:00'), end: z('16:50'), title: 'DSM', detail: 'Grace', ticket: null, activeMinutes: 50 });
});

test('a lane logged only from / names the directories its transcript worked in', () => {
  const lanes = lanesOf(block('13:00', '13:20', { repo: '/' }));
  const digests = { [S]: { title: 'Mod', skills: [], commits: [], cwds: ['/', '/home/dev', '/home/dev/projects/acme-orchestrator', '/home/dev/apps/claude-voice'] } };
  assert.deepEqual(build({ lanes, digests, ignoreRepos: ['/', 'dev'] }).lanes[0].repos, ['acme-orchestrator', 'claude-voice']);
});

const WORK = { start: '09:00', end: '17:00' };

test('holes are only looked for inside work hours, from their start to their end', () => {
  // Local 10:30 to 12:00 and 13:00 to 16:00, then 22:00 to 23:00 at night.
  const lanes = lanesOf(block('14:30', '16:00'), block('17:00', '20:00'), block('02:00', '03:00', { start: '2026-10-23T02:00:00Z', end: '2026-10-23T03:00:00Z', id: `${S}~night` }));
  const model = build({ lanes, workHours: WORK, lunch: null });
  assert.deepEqual(model.holes.map((h) => h.id), [`${DAY}~09:00`, `${DAY}~12:00`, `${DAY}~16:00`]);
  assert.equal(model.holes[0].end, z('14:30'));
  assert.equal(model.holes[2].end, z('21:00'));
});

test('the model gives the work hours of the day and the time spent outside them', () => {
  const lanes = lanesOf(block('12:00', '13:30'), block('20:30', '21:30'));
  const model = build({ lanes, workHours: WORK });
  assert.deepEqual(model.workHours, { start: z('13:00'), end: z('21:00') });
  assert.equal(model.outsideMinutes, 90);
});

test('lunch is never asked as a hole, and the model gives its hours', () => {
  // Local 09:00 to 11:40, then 13:20 to 17:00: lunch leaves two 20-minute stretches, too short for a hole.
  const lanes = lanesOf(block('13:00', '15:40'), block('17:20', '21:00'));
  const model = build({ lanes, workHours: WORK, lunch: { start: '12:00', end: '13:00' } });
  assert.deepEqual(model.holes, []);
  assert.deepEqual(model.lunch, { start: z('16:00'), end: z('17:00') });
  assert.deepEqual(build({ lanes, workHours: WORK, lunch: null }).holes.map((h) => h.id), [`${DAY}~11:40`]);
});

test('a recorded meeting seen in the calendar is one block, titled by the calendar, with its note and planned hours', () => {
  const events = [
    { source: 'agenda', at: z('14:00'), end: z('14:30'), title: 'Planning', detail: null, ticket: null },
    { source: 'réunions', at: z('14:10'), end: z('14:40'), title: 'Tour', detail: 'Core', ticket: null },
  ];
  const model = build({ events });
  assert.deepEqual(model.sources.map((s) => s.source), ['réunions']);
  const [b] = model.sources[0].blocks;
  assert.deepEqual([b.title, b.note, b.planned.at, b.start], ['Planning', 'Tour', z('14:00'), z('14:10')]);
});
