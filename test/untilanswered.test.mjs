import { test } from 'node:test';
import assert from 'node:assert/strict';
import { untilAnswered } from '../web/untilanswered.js';

test('a request that cannot reach the server is tried again, waiting longer each time', async () => {
  const waits = [];
  let attempts = 0;
  const request = async () => {
    attempts += 1;
    if (attempts < 6) throw new TypeError('Failed to fetch');
    return { ok: true };
  };
  const answer = await untilAnswered(request, async (ms) => { waits.push(ms); });
  assert.deepEqual(answer, { ok: true });
  assert.deepEqual(waits, [500, 1000, 2000, 4000, 5000]);
});

test('an answer is returned at once, a refusal included', async () => {
  let attempts = 0;
  const answer = await untilAnswered(async () => { attempts += 1; return { ok: false, status: 403 }; }, async () => assert.fail('must not wait'));
  assert.equal(answer.status, 403);
  assert.equal(attempts, 1);
});
