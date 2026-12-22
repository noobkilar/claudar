import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSelfUpdate, reasonOf, runOfLog } from '../server/selfupdate.mjs';

const fakeGit = (answers) => async (args) => {
  const key = args.join(' ');
  const hit = Object.entries(answers).find(([k]) => key.startsWith(k));
  if (!hit) throw new Error(`unexpected git ${key}`);
  return hit[1];
};
const answers = {
  fetch: '',
  'log -1 --format=%H%x09%cI%x09%s HEAD': 'aaaaaaa1111\t2026-12-15T10:00:00-05:00\told subject',
  'log -1 --format=%H%x09%cI%x09%s origin/main': 'bbbbbbb2222\t2026-12-16T10:00:00-05:00\tnew subject',
  'rev-list --count HEAD..origin/main': '4',
  'rev-list --count origin/main..HEAD': '0',
  'rev-parse --abbrev-ref HEAD': 'main',
  'status --porcelain': '',
};

test('the status says how far behind origin/main the checkout is, with both commits', async () => {
  const update = createSelfUpdate({ dir: '/x', stateDir: mkdtempSync(join(tmpdir(), 'su-')), git: fakeGit(answers) });
  const status = await update.read();
  assert.equal(status.behindCount, 4);
  assert.deepEqual([status.installed.short, status.latest.short, status.latest.subject], ['aaaaaaa', 'bbbbbbb', 'new subject']);
  assert.equal(status.canUpdate, true);
  assert.equal(status.run.state, 'idle');
});

test('a checkout off main, with local changes or ahead of main cannot update, and says why', () => {
  assert.equal(reasonOf({ branch: 'main', isDirty: false, aheadCount: 0 }), null);
  assert.equal(reasonOf({ branch: 'stories/x', isDirty: false, aheadCount: 0 }), 'not-main');
  assert.equal(reasonOf({ branch: 'main', isDirty: true, aheadCount: 0 }), 'local-changes');
  assert.equal(reasonOf({ branch: 'main', isDirty: false, aheadCount: 2 }), 'diverged');
});

test('a git failure is reported as an error, not thrown', async () => {
  const update = createSelfUpdate({ dir: '/x', stateDir: mkdtempSync(join(tmpdir(), 'su-')), git: async () => { throw Object.assign(new Error('x'), { stderr: 'fatal: no remote\nmore' }); } });
  const status = await update.read();
  assert.equal(status.error, 'fatal: no remote');
  assert.equal(status.canUpdate, undefined);
});

test('a run is read from the end of its log, which survives the restart it causes', () => {
  assert.equal(runOfLog(null, { modifiedAt: 0, now: 0 }).state, 'idle');
  assert.equal(runOfLog('ok\n', { modifiedAt: 1000, now: 2000 }).state, 'running');
  assert.equal(runOfLog('ok\nexit=0\n', { modifiedAt: 1000, now: 2000 }).state, 'succeeded');
  assert.deepEqual(runOfLog('update: local changes\nexit=4\n', { modifiedAt: 1000, now: 2000 }), { state: 'failed', exitCode: 4 });
  assert.equal(runOfLog('ok\n', { modifiedAt: 0, now: 16 * 60_000 }).state, 'failed');
});

test('starting runs the script in its own unit under systemd, once, and the log skips the closing line', () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'su-'));
  const launched = [];
  const update = createSelfUpdate({ dir: '/repo', stateDir, git: fakeGit(answers), isSystemd: () => true, launch: (cmd, args) => { launched.push([cmd, ...args]); return { unref() {}, on() {} }; } });
  assert.equal(update.start().state, 'running');
  assert.equal(update.start().state, 'running');
  assert.equal(launched.length, 1);
  assert.deepEqual(launched[0].slice(0, 6), ['systemd-run', '--user', '--collect', '--quiet', '--unit=claudar-update', '--setenv=PATH']);
  assert.match(launched[0].at(-1), /bash scripts\/update\.sh/);
  writeFileSync(join(stateDir, 'update.log'), 'merged\nexit=0\n');
  assert.deepEqual(update.log(0), { lines: ['merged'], next: 1 });
  assert.equal(update.state().state, 'succeeded');
  assert.match(readFileSync(join(stateDir, 'update.log'), 'utf8'), /exit=0/);
});
