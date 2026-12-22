import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PING_TEXT, createPingFilter } from '../server/pings.mjs';

const user = (text) => ({ type: 'user', message: { role: 'user', content: text } });

test('drops a ping and the turn answering it', () => {
  const filter = createPingFilter();
  const lines = [
    user(PING_TEXT),
    { type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } },
    { type: 'system', subtype: 'turn_duration', durationMs: 900 },
    user('a real question'),
  ];
  assert.deepEqual(lines.map((l) => filter.accept(l)), [false, false, false, true]);
  assert.equal(filter.pings(), 1);
});

test('keeps a user line that only mentions the prefix mid-text', () => {
  const filter = createPingFilter();
  assert.equal(filter.accept(user('what does [claudar keep-alive] do?')), true);
});

test('a ping sent as a content array is dropped too', () => {
  const filter = createPingFilter();
  assert.equal(filter.accept({ type: 'user', message: { content: [{ type: 'text', text: PING_TEXT }] } }), false);
});
