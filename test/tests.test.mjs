import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTestProcesses, liveTaskOf, liveTasks } from '../server/tests.mjs';

test('parseTestProcesses keeps the vitest and playwright main processes, not their workers', () => {
  const ps = [
    '  101   42 node /w/spa/node_modules/.bin/vitest --project=app --run src/a.spec.ts',
    '  102   40 node /w/spa/node_modules/vitest/dist/workers/forks.js',
    '  103  300 node /w/qa/node_modules/.bin/playwright test e2e/x.e2e.ts --project=local-3',
    '  104   10 /home/u/.bun/bin/bun x vitest --ui --coverage',
    '  105    5 node /w/qa/node_modules/playwright-core/lib/server/chromium.js',
    '  106    1 grep vitest',
  ].join('\n');
  assert.deepEqual(parseTestProcesses(ps).map((p) => [p.pid, p.kind, p.elapsedS]), [[101, 'vitest', 42], [103, 'playwright', 300], [104, 'vitest', 10]]);
  assert.equal(parseTestProcesses(ps)[0].args, '--project=app --run src/a.spec.ts');
});

test('liveTaskOf climbs to the shell Claude Code writes the output from', () => {
  const parents = { 30: 20, 20: 10, 10: 1 };
  const fds = { '30:1': 'pipe:[1]', '20:1': 'pipe:[2]', '10:1': '/tmp/claude-1000/-p/29e6dcaa-e9ea-4353-b546-723de79b93ef/tasks/bk7mf.output' };
  assert.deepEqual(liveTaskOf(30, { parent: (p) => parents[p] ?? 0, fd: (p, n) => fds[`${p}:${n}`] ?? null }),
    { sessionId: '29e6dcaa-e9ea-4353-b546-723de79b93ef', task: 'bk7mf', file: '/tmp/claude-1000/-p/29e6dcaa-e9ea-4353-b546-723de79b93ef/tasks/bk7mf.output' });
  assert.equal(liveTaskOf(30, { parent: () => 0, fd: () => null }), null);
});

test('liveTasks lists each task file written to, once', () => {
  const f = '/tmp/claude-1000/-p/29e6dcaa-e9ea-4353-b546-723de79b93ef/tasks/abc1.output';
  const fds = { 5: f, 6: f, 7: '/dev/null' };
  assert.deepEqual(liveTasks({ pids: () => [5, 6, 7], fd: (p) => fds[p] }), [{ sessionId: '29e6dcaa-e9ea-4353-b546-723de79b93ef', task: 'abc1', pid: 5, file: f }]);
});
