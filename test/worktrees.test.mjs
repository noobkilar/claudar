import './team-profile.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorktreeList, ticketOf, parseSlotCeiling, parseSlotContainers, costByTicket, sessionTickets, groupByTicket } from '../server/worktrees.mjs';

const PORCELAIN = `worktree /home/u/acme/api
HEAD 1111111111111111111111111111111111111111
branch refs/heads/main

worktree /home/u/slots/ABC-9510/api
HEAD 2222222222222222222222222222222222222222
branch refs/heads/stories/ABC-9510-flaky-audit

worktree /tmp/x/api
HEAD 3333333333333333333333333333333333333333
detached
prunable gitdir file points to non-existent location
`;

test('parseWorktreeList: the main checkout is marked, branches lose refs/heads, prunable is kept', () => {
  const list = parseWorktreeList(PORCELAIN, 'api');
  assert.equal(list.length, 3);
  assert.deepEqual(list[0], { repo: 'api', path: '/home/u/acme/api', branch: 'main', isMain: true, isDetached: false, isPrunable: false });
  assert.equal(list[1].branch, 'stories/ABC-9510-flaky-audit');
  assert.equal(list[1].isMain, false);
  assert.equal(list[2].branch, null);
  assert.equal(list[2].isDetached, true);
  assert.equal(list[2].isPrunable, true);
});

test('ticketOf: the first ticket id among the texts, or null', () => {
  assert.equal(ticketOf('stories/ABC-9510-flaky', '/x'), 'ABC-9510');
  assert.equal(ticketOf(null, '/home/u/slots/QAT-137/qa'), 'QAT-137');
  assert.equal(ticketOf('main', '/home/u/acme/api'), null);
});

test('parseSlotCeiling: reads "slots  2 of 3" from slots status, null when absent', () => {
  assert.deepEqual(parseSlotCeiling('  host linux\n  slots  2 of 3 (the hard ceiling)\n'), { used: 2, ceiling: 3 });
  assert.equal(parseSlotCeiling('nothing here'), null);
});

test('parseSlotContainers: counts running and total containers per ticket from docker ps lines', () => {
  const lines = [
    JSON.stringify({ State: 'running', Labels: 'a=b,acme.slot=2,acme.ticket=ABC-9510' }),
    JSON.stringify({ State: 'exited', Labels: 'acme.slot=2,acme.ticket=ABC-9510' }),
    JSON.stringify({ State: 'running', Labels: 'acme.slot=3,acme.ticket=ABC-8714' }),
    'not json',
  ].join('\n');
  assert.deepEqual(parseSlotContainers(lines), { 'ABC-9510': { running: 1, total: 2 }, 'ABC-8714': { running: 1, total: 1 } });
});

test('sessionTickets: the branch ticket wins, else the most frequent hint', () => {
  const events = [
    { session: 'a', ticket: null, hint: 'ABC-1' },
    { session: 'a', ticket: null, hint: 'ABC-2' },
    { session: 'a', ticket: null, hint: 'ABC-2' },
    { session: 'b', ticket: 'ABC-3', hint: 'ABC-4' },
    { session: 'b', ticket: null, hint: 'ABC-4' },
    { session: 'c', ticket: null, hint: null },
    { ticket: 'ABC-9' },
  ];
  const map = sessionTickets(events);
  assert.equal(map.get('a'), 'ABC-2');
  assert.equal(map.get('b'), 'ABC-3');
  assert.equal(map.get('c'), null);
  assert.equal(map.size, 3);
});

test('costByTicket: sums each period per ticket, sessions with no ticket left out', () => {
  const costs = { today: { a: 1, b: 2 }, week: { a: 10, b: 20, c: 5 } };
  const out = costByTicket(costs, (id) => ({ a: 'ABC-1', b: 'ABC-1', c: null })[id]);
  assert.deepEqual(out.get('ABC-1'), { today: 3, week: 30 });
  assert.equal(out.size, 1);
});

test('groupByTicket: worktrees and slots of one ticket share a row, sorted by week cost', () => {
  const worktrees = [
    { repo: 'api', path: '/s/ABC-1/api', branch: 'stories/ABC-1-x', isMain: false },
    { repo: 'spa', path: '/s/ABC-1/spa', branch: 'stories/ABC-1-x', isMain: false },
    { repo: 'qa', path: '/q/ABC-2', branch: 'stories/ABC-2-y', isMain: false },
    { repo: 'api', path: '/acme/api', branch: 'main', isMain: true },
  ];
  const slots = [{ ticket: 'ABC-1', slot: 2, ports: { api: 8093 } }, { ticket: 'ABC-3', slot: 3, ports: {} }];
  const costs = new Map([['ABC-1', { today: 1, week: 3 }], ['ABC-2', { today: 0, week: 9 }], ['ABC-99', { today: 5, week: 50 }]]);
  const rows = groupByTicket({ worktrees, slots, containers: { 'ABC-1': { running: 3, total: 3 } }, costs });
  assert.deepEqual(rows.map((r) => r.ticket), ['ABC-2', 'ABC-1', 'ABC-3']);
  const one = rows[1];
  assert.deepEqual(one.slot, { index: 2, ports: { api: 8093 }, containers: { running: 3, total: 3 } });
  assert.deepEqual(one.worktrees.map((w) => w.repo), ['api', 'spa']);
  assert.deepEqual(one.cost, { today: 1, week: 3 });
  assert.deepEqual(rows[2].worktrees, []);
  assert.deepEqual(rows[2].slot.containers, { running: 0, total: 0 });
});
