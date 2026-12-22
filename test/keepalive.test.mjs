import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKeepAlive, decorate } from '../server/keepalive.mjs';
import { PING_TEXT } from '../server/pings.mjs';

const T0 = Date.parse('2026-12-08T10:00:00Z');
const row = (over = {}) => ({ pane: 'w1:p1', sessionId: 's1', status: 'idle', keepAlive: true, lastActivityAt: new Date(T0).toISOString(), ...over });

function setup() {
  let clock = T0;
  const sent = [];
  const herdr = { prompt: async (pane, text) => sent.push([pane, text]) };
  const ka = createKeepAlive({ herdr, now: () => clock });
  return { ka, sent, advance: (ms) => (clock += ms) };
}

test('pings an idle session once its interval has passed since last activity', async () => {
  const { ka, sent, advance } = setup();
  advance(239_000);
  assert.deepEqual(await ka.tick([row()], () => '5m'), []);
  advance(2_000);
  assert.deepEqual(await ka.tick([row()], () => '5m'), ['s1']);
  assert.deepEqual(sent, [['w1:p1', PING_TEXT]]);
});

test('pings a done session too', async () => {
  const { ka, advance } = setup();
  advance(3_300_001);
  assert.deepEqual(await ka.tick([row({ status: 'done' })], () => '1h'), ['s1']);
});

test('never pings working or blocked', async () => {
  const { ka, advance } = setup();
  advance(10_000_000);
  assert.deepEqual(await ka.tick([row({ status: 'working' }), row({ sessionId: 's2', status: 'blocked' })], () => '5m'), []);
});

test('does not ping a session with keep-alive off', async () => {
  const { ka, advance } = setup();
  advance(10_000_000);
  assert.deepEqual(await ka.tick([row({ keepAlive: false })], () => '5m'), []);
});

test('does not ping twice within one interval', async () => {
  const { ka, advance } = setup();
  advance(241_000);
  await ka.tick([row()], () => '5m');
  advance(10_000);
  assert.deepEqual(await ka.tick([row()], () => '5m'), []);
  advance(240_000);
  assert.deepEqual(await ka.tick([row()], () => '5m'), ['s1']);
});

test('warning is set at a 5 minute TTL and the box stays on', () => {
  const [r] = decorate([row()], () => '5m', () => 312_000);
  assert.equal(r.keepAlive, true);
  assert.equal(r.keepAliveWarning, true);
  assert.equal(r.keepAliveCostPerHour, 468300);
  assert.equal(decorate([row()], () => '1h', () => 312_000)[0].keepAliveWarning, false);
});

test('never pings a session whose cache already expired: that would rewrite it, not keep it', async () => {
  const { ka, advance } = setup();
  advance(301_000);
  assert.deepEqual(await ka.tick([row()], () => '5m'), []);
  advance(3_600_000);
  assert.deepEqual(await ka.tick([row({ sessionId: 's2' })], () => '1h'), []);
});
