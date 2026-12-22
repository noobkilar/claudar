import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLoopWatch } from '../server/looplag.mjs';

const watchWith = (overrides = {}) => {
  const lines = [];
  const clock = { now: 1000 };
  const watch = createLoopWatch({ thresholdMs: 500, intervalMs: 100, clock: () => clock.now, log: (l) => lines.push(l), ...overrides });
  return { watch, lines, clock };
};

test('a check on time logs nothing', () => {
  const { watch, lines, clock } = watchWith();
  watch.check();
  clock.now += 105;
  watch.check();
  assert.deepEqual(lines, []);
});

test('a lag past the threshold logs its length', () => {
  const { watch, lines, clock } = watchWith();
  watch.check();
  clock.now += 100 + 1200;
  watch.check();
  assert.equal(lines.length, 1);
  assert.match(lines[0], /event loop blocked 1200 ms/);
});

test('the log names the requests that ran during the stall', () => {
  const { watch, lines, clock } = watchWith();
  watch.check();
  clock.now += 10;
  const end = watch.track('GET /session');
  clock.now += 1300;
  end();
  const early = watch.track('GET /old');
  clock.now += 1;
  early();
  watch.check();
  assert.match(lines[0], /GET \/session/);
});

test('a request that ended before the stall is not named', () => {
  const { watch, lines, clock } = watchWith();
  const end = watch.track('GET /old');
  clock.now += 5;
  end();
  watch.check();
  clock.now += 3000;
  watch.check();
  assert.doesNotMatch(lines[0], /GET \/old/);
});

test('a request still running is named too', () => {
  const { watch, lines, clock } = watchWith();
  watch.check();
  watch.track('POST /prompt');
  clock.now += 900;
  watch.check();
  assert.match(lines[0], /POST \/prompt/);
});
