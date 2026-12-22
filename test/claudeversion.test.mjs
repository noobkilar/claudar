import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newestVersion, createClaudeVersions } from '../server/claudeversion.mjs';

test('newestVersion compares version numbers, not text', () => {
  assert.equal(newestVersion(['2.1.99', '2.1.340', '2.1.4', 'junk']), '2.1.340');
  assert.equal(newestVersion([]), null);
});

test('a session is outdated when its claude binary is older than the newest installed', async () => {
  const herdr = { request: async (method, { pane_id }) => ({ process_info: { foreground_processes: [{ pid: pane_id === 'w1:p1' ? 11 : 22, name: 'claude' }] } }) };
  const versions = createClaudeVersions({
    herdr,
    listVersions: () => ['2.1.339', '2.1.340'],
    readExe: (pid) => (pid === 11 ? '/home/u/.local/share/claude/versions/2.1.339' : '/home/u/.local/share/claude/versions/2.1.340'),
  });
  assert.deepEqual(await versions.of('w1:p1'), { running: '2.1.339', newest: '2.1.340', isOutdated: true });
  assert.deepEqual(await versions.of('w1:p2'), { running: '2.1.340', newest: '2.1.340', isOutdated: false });
});

test('no claude in the pane, or herdr down: nothing is claimed', async () => {
  const versions = createClaudeVersions({ herdr: { request: async () => { throw new Error('down'); } }, listVersions: () => ['2.1.340'], readExe: () => null });
  assert.deepEqual(await versions.of('w1:p1'), { running: null, newest: '2.1.340', isOutdated: false });
});
