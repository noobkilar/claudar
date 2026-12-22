import { test } from 'node:test';
import assert from 'node:assert/strict';
import { e2eRecapOf } from '../web/testparse.js';

const LIVE = `Running 5 tests using 2 workers

  ✓  1 [local-3] › spa/a.e2e.ts:10:5 › Leave › an employee asks for a day off @ABC-1 (4.2s)
  ✘  2 [local-3] › spa/b.e2e.ts:20:5 › Leave › the manager approves it @ABC-1 (12.0s)
  -  3 [local-3] › spa/c.e2e.ts:5:5 › Leave › skipped one
`;

test('e2eRecapOf counts a list reporter run as it goes, failures by title', () => {
  assert.deepEqual(e2eRecapOf(LIVE), { total: 5, passed: 1, failed: 1, skipped: 1, flaky: 0, duration: null, failures: [{ title: 'Leave › the manager approves it @ABC-1', where: 'spa/b.e2e.ts:20' }] });
});

test('e2eRecapOf: a retry that passes is flaky, not a failure; the summary has the last word', () => {
  const done = `${LIVE}  ✓  4 [local-3] › spa/b.e2e.ts:20:5 › Leave › the manager approves it @ABC-1 (retry #1) (9.0s)
  ✓  5 [local-3] › spa/d.e2e.ts:1:1 › Leave › d (1.0s)

  1 flaky
    [local-3] › spa/b.e2e.ts:20:5 › Leave › the manager approves it @ABC-1
  1 skipped
  2 passed (31.4s)
`;
  const r = e2eRecapOf(done);
  assert.deepEqual({ passed: r.passed, failed: r.failed, flaky: r.flaky, skipped: r.skipped, duration: r.duration, failures: r.failures }, { passed: 2, failed: 0, flaky: 1, skipped: 1, duration: '31.4s', failures: [] });
});

test('e2eRecapOf returns null for output with no Playwright line', () => {
  assert.equal(e2eRecapOf('hello'), null);
});
