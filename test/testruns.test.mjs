import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vitestRecapOf, runnerOf, isTestCommand, testSummaryOf, testRunsOf, taskOfOutputPath } from '../server/testruns.mjs';

test('isTestCommand: test runners only', () => {
  for (const c of ['bun x vitest --run src/a.spec.ts', 'cd qa && bunx playwright test e2e/x.e2e.ts', 'bun run test:unit', 'php artisan test --filter Foo', 'vendor/bin/phpunit', 'bun run e2e:run:local', 'bunx test-storybook --url http://localhost:6006', 'bun run storybook:test', 'npx jest src', 'npm test', 'for f in test/*.test.mjs; do node --test $f; done', 'node --test scripts/lib/cab-cadence.test.mjs 2>&1', 'timeout 600 node --test --test-timeout=20000 test/*.test.mjs', 'node --experimental-vm-modules --test', 'node --run test', 'pytest -q tests', 'python3 -m pytest', 'go test ./...', 'cargo test', 'deno test', 'bundle exec rspec', 'npx mocha', 'make test', 'bash scripts/tests/test-setup.sh --phased', 'bats test/', 'composer test'])
    assert.equal(isTestCommand(c), true, c);
  for (const c of ['git status', 'grep -n test src', 'cat test/a.test.mjs', 'ls e2e', "git commit -m 'run vitest'", "python3 - <<'EOF'\ns='bun x vitest --run'\nEOF", 'echo playwright test', 'node --test-reporter=tap x.mjs', 'node server/main.mjs', 'bash scripts/setup.sh', 'make build']) assert.equal(isTestCommand(c), false, c);
});

test('a test command run through rtk is still a test command', () => {
  assert.equal(isTestCommand('rtk playwright test e2e'), true);
  assert.equal(isTestCommand('cd qa && rtk vitest run'), true);
  assert.equal(isTestCommand('rtk git status'), false);
});

test('testSummaryOf reads vitest, playwright, node --test and phpunit endings', () => {
  assert.deepEqual(testSummaryOf(' Test Files  2 passed (2)\n      Tests  1 failed | 14 passed (15)\n'), { passed: 14, failed: 1 });
  assert.deepEqual(testSummaryOf('  3 passed (12.1s)\n  1 flaky\n  2 failed\n'), { passed: 3, failed: 2 });
  assert.deepEqual(testSummaryOf('ℹ pass 21\nℹ fail 0\n'), { passed: 21, failed: 0 });
  assert.deepEqual(testSummaryOf('OK (12 tests, 40 assertions)'), { passed: 12, failed: 0 });
  assert.deepEqual(testSummaryOf('FAILURES!\nTests: 10, Assertions: 30, Failures: 2.'), { passed: 8, failed: 2 });
  assert.equal(testSummaryOf('nothing here'), null);
});

test('testSummaryOf adds up several node --test reports, and reads pytest and cargo', () => {
  assert.deepEqual(testSummaryOf('ℹ tests 3\nℹ pass 3\nℹ fail 0\nℹ tests 5\nℹ pass 4\nℹ fail 1\n'), { passed: 7, failed: 1 });
  assert.deepEqual(testSummaryOf('..F.\n==== 1 failed, 12 passed, 2 skipped in 0.42s ====\n'), { passed: 12, failed: 1 });
  assert.deepEqual(testSummaryOf('======== 8 passed in 1.02s ========'), { passed: 8, failed: 0 });
  assert.deepEqual(testSummaryOf('test result: ok. 5 passed; 0 failed; 0 ignored\ntest result: FAILED. 2 passed; 1 failed; 0 ignored\n'), { passed: 7, failed: 1 });
});

test('testSummaryOf reads the TAP reporter ending of node --test', () => {
  assert.deepEqual(testSummaryOf('# tests 4\n# pass 3\n# fail 1'), { passed: 3, failed: 1 });
});

test('taskOfOutputPath gives the session and the task of a live output file', () => {
  assert.deepEqual(taskOfOutputPath('/tmp/claude-1000/-home-x/29e6dcaa-e9ea-4353-b546-723de79b93ef/tasks/bk7mfzlkd.output'), { sessionId: '29e6dcaa-e9ea-4353-b546-723de79b93ef', task: 'bk7mfzlkd' });
  assert.equal(taskOfOutputPath('/dev/pts/3'), null);
});

test('testRunsOf pairs each test command with its result, newest first', () => {
  const lines = [
    { timestamp: '2026-12-09T10:00:00Z', type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'bun x vitest --run', description: 'Run unit tests' } }] } },
    { timestamp: '2026-12-09T10:01:00Z', type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'Tests  2 passed (2)' }] }] } },
    { timestamp: '2026-12-09T10:02:00Z', type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'git status' } }] } },
    { timestamp: '2026-12-09T10:03:00Z', type: 'assistant', message: { content: [{ type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'bunx playwright test', run_in_background: true } }] } },
  ];
  const runs = testRunsOf(lines);
  assert.deepEqual(runs.map((r) => [r.id, r.state]), [['t3', 'running'], ['t1', 'passed']]);
  assert.equal(runs[1].endedAt, '2026-12-09T10:01:00Z');
  assert.deepEqual(runs[1].summary, { passed: 2, failed: 0 });
  assert.equal(runs[1].description, 'Run unit tests');
});

test('runnerOf names the runner segment, wrappers kept', () => {
  assert.equal(runnerOf('cd qa && bunx playwright test e2e/x.e2e.ts --project=local-3'), 'bunx playwright test e2e/x.e2e.ts --project=local-3');
  assert.equal(runnerOf('git status'), null);
});

test('vitestRecapOf reads files, tests, duration and the failed tests', () => {
  const out = [
    ' FAIL  src/a.spec.ts > FCard > renders the title',
    ' × src/b.spec.ts > useThing > returns null 12ms',
    ' Test Files  1 failed | 12 passed (13)',
    '      Tests  2 failed | 50 passed | 1 skipped (53)',
    '   Duration  4.21s (transform 1.2s)',
  ].join('\n');
  assert.deepEqual(vitestRecapOf(out), {
    files: { passed: 12, failed: 1 }, tests: { passed: 50, failed: 2, skipped: 1 }, duration: '4.21s',
    failures: ['src/a.spec.ts > FCard > renders the title', 'src/b.spec.ts > useThing > returns null'],
  });
  assert.equal(vitestRecapOf('ℹ pass 3'), null);
});

test('a test run whose summary was cut off still reads as failed from its failure lines', () => {
  const lines = [
    { timestamp: '2026-12-10T10:00:00Z', type: 'assistant', message: { content: [{ type: 'tool_use', id: 'x', name: 'Bash', input: { command: 'node --test a.test.mjs 2>&1 | tail -8' } }] } },
    { timestamp: '2026-12-10T10:00:02Z', type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: "    code: 'ERR_ASSERTION',\n    actual: 1,\n    expected: 2,\n  }" }] } },
  ];
  assert.equal(testRunsOf(lines)[0].state, 'failed');
});

test('the counts of a report shortened by rtk are read', () => {
  assert.deepEqual(testSummaryOf('PASS (1) FAIL (1) skipped (1)\n\n1. bad\n\nTime: 1012ms'), { passed: 1, failed: 1 });
  assert.deepEqual(testSummaryOf('PASS (3) FAIL (0)\n\nTime: 673ms'), { passed: 3, failed: 0 });
  assert.deepEqual(testSummaryOf('Pytest: 2 passed, 1 failed in 0.04s\n\nFailures:'), { passed: 2, failed: 1 });
  assert.deepEqual(testSummaryOf('Pytest: 5 passed in 0.04s'), { passed: 5, failed: 0 });
  assert.deepEqual(testSummaryOf('cargo test: 3 passed (1 suite, 0.00s)'), { passed: 3, failed: 0 });
});
