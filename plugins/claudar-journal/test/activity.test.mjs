import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toLanes } from '../src/activity.mjs';

const TZ = 'America/Toronto';
const S = 'aaaaaaaa-0000-0000-0000-000000000001';
const at = (hhmm, day = '2026-10-22') => `${day}T${hhmm}:00Z`;
const line = (hhmm, extra = {}) => ({ at: at(hhmm), session: S, event: 'UserPromptSubmit', repo: 'api', branch: 'stories/ABC-1-x', ticket: 'ABC-1', ...extra });

test('three prompts 5 min apart on a ticket branch make one block', () => {
  const [lane] = toLanes([line('14:00'), line('14:05'), line('14:10')], '2026-10-22', TZ);
  assert.equal(lane.blocks.length, 1);
  const [block] = lane.blocks;
  assert.equal(block.ticket, 'ABC-1');
  assert.equal(block.ticketSource, 'branch');
  assert.equal(block.activeMinutes, 10);
  assert.equal(block.id, `${S}~${at('14:00')}`);
});

test('a 20-minute pause splits the block', () => {
  const [lane] = toLanes([line('14:00'), line('14:05'), line('14:25'), line('14:30')], '2026-10-22', TZ);
  assert.equal(lane.blocks.length, 2);
});

test('a ticket change without a pause splits the block', () => {
  const main = { branch: 'main', ticket: null };
  const lines = [line('14:00'), line('14:05'), line('14:10', { ...main, hint: 'ABC-2' }), line('14:15', main), line('14:20', main)];
  const blocks = toLanes(lines, '2026-10-22', TZ)[0].blocks;
  assert.equal(blocks.length, 2);
  assert.equal(blocks[1].ticket, 'ABC-2');
  assert.equal(blocks[1].ticketSource, 'hint');
});

test('a feature root credits the latest hint', () => {
  const root = { branch: 'features/x/ABC-9-root', ticket: 'ABC-9' };
  const lines = [line('14:00', { ...root, hint: 'ABC-3' }), line('14:05', root), line('14:10', root)];
  const blocks = toLanes(lines, '2026-10-22', TZ)[0].blocks;
  assert.equal(blocks.at(-1).ticket, 'ABC-3');
});

test('a session crossing local midnight is cut at midnight', () => {
  // 23:50 to 00:20 in Toronto (EDT, UTC-4) is 03:50 to 04:20 UTC on 2026-10-23.
  const lines = ['03:50', '04:00', '04:10', '04:20'].map((t) => line(t, { at: at(t, '2026-10-23') }));
  const before = toLanes(lines, '2026-10-22', TZ)[0].blocks;
  const after = toLanes(lines, '2026-10-23', TZ)[0].blocks;
  assert.equal(before.at(-1).end, '2026-10-23T04:00:00Z');
  assert.equal(after[0].start, '2026-10-23T04:00:00Z');
  assert.equal(before[0].activeMinutes + after[0].activeMinutes, 30);
});

test('a key typed in a prompt with an unknown project is not a ticket', () => {
  const main = { branch: 'main', ticket: null };
  const lines = [line('13:00'), line('13:05'), line('14:00', { ...main, hint: 'AGPL-3', via: 'prompt', session: 'b' }), line('14:05', { ...main, session: 'b' })];
  const lane = toLanes(lines, '2026-10-22', TZ).find((l) => l.session === 'b');
  assert.equal(lane.blocks[0].ticket, null);
});
