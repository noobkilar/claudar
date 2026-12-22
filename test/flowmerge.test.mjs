import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createForges } from '../web/forge.js';
import { pullRefOf, createMerger } from '../server/flowmerge.mjs';

const SHA = 'a'.repeat(40);
const forges = createForges({ gitlab: { host: 'gitlab.example' } });
const GH = 'https://github.com/o/r/pull/12';
const GL = 'https://gitlab.example/g/p/-/merge_requests/7';

test('a pull request URL of the work\'s own repository parses', () => {
  assert.deepEqual(pullRefOf(GH, forges, { project: 'o/r' }), { forge: 'github', host: 'github.com', project: 'o/r', iid: 12 });
  assert.deepEqual(pullRefOf(GL, forges, { project: 'g/p' }), { forge: 'gitlab', host: 'gitlab.example', project: 'g/p', iid: 7 });
});

test('anything else gives null', () => {
  const remote = { project: 'o/r' };
  for (const url of [`${GH}#issuecomment-1`, `${GH}/files`, 'https://github.com/o/other/pull/12', 'https://github.com/o/r/issues/12',
    'https://git.elsewhere.org/o/r/pull/12', `${GH}\nhttps://evil.example`, `${GH} `, '', null]) {
    assert.equal(pullRefOf(url, forges, remote), null, String(url));
  }
  assert.equal(pullRefOf(GH, forges, { host: 'gitlab.example', project: 'o/r' }), null);
});

function recorder(answer = '') {
  const calls = [];
  return { calls, exec: async (file, args) => { calls.push([file, ...args]); return answer; } };
}

test('GitHub merge is a plain merge commit pinned to the sha', async () => {
  const { calls, exec } = recorder();
  await createMerger({ exec }).merge(pullRefOf(GH, forges, { project: 'o/r' }), SHA);
  assert.deepEqual(calls, [['gh', 'pr', 'merge', GH, '--merge', '--match-head-commit', SHA]]);
});

test('GitHub view reads state and head', async () => {
  const { calls, exec } = recorder('{"state":"MERGED","headRefOid":"' + SHA + '"}');
  const seen = await createMerger({ exec }).view(pullRefOf(GH, forges, { project: 'o/r' }));
  assert.deepEqual(calls, [['gh', 'pr', 'view', GH, '--json', 'state,headRefOid']]);
  assert.deepEqual(seen, { state: 'merged', headSha: SHA });
});

test('GitLab merge turns auto-merge off and pins the sha', async () => {
  const { calls, exec } = recorder();
  await createMerger({ exec }).merge(pullRefOf(GL, forges, { project: 'g/p' }), SHA);
  assert.deepEqual(calls, [['glab', 'mr', 'merge', '7', '--repo', 'gitlab.example/g/p', '--sha', SHA, '--auto-merge=false', '--yes']]);
});

test('GitLab view reads state and sha', async () => {
  const { calls, exec } = recorder('{"state":"opened","sha":"' + SHA + '"}');
  const seen = await createMerger({ exec }).view(pullRefOf(GL, forges, { project: 'g/p' }));
  assert.deepEqual(calls, [['glab', 'mr', 'view', '7', '--repo', 'gitlab.example/g/p', '--output', 'json']]);
  assert.deepEqual(seen, { state: 'open', headSha: SHA });
});

test('no forbidden flag, no bad sha', async () => {
  const { calls, exec } = recorder();
  const merger = createMerger({ exec });
  await merger.merge(pullRefOf(GH, forges, { project: 'o/r' }), SHA);
  for (const flag of ['--squash', '--admin', '--auto', '--rebase']) assert.ok(!calls[0].includes(flag));
  await assert.rejects(merger.merge(pullRefOf(GH, forges, { project: 'o/r' }), '--admin'));
  assert.equal(calls.length, 1);
});

test('a failed CLI rejects with the first line of stderr, cut at 300', async () => {
  const exec = async () => { throw Object.assign(new Error('Command failed'), { stderr: `${'x'.repeat(400)}\nsecond` }); };
  const merger = createMerger({ exec });
  await assert.rejects(merger.view(pullRefOf(GH, forges, { project: 'o/r' })), (e) => e.message === 'x'.repeat(300));
  const noStderr = createMerger({ exec: async () => { throw new Error('spawn gh ENOENT'); } });
  await assert.rejects(noStderr.merge(pullRefOf(GH, forges, { project: 'o/r' }), SHA), /ENOENT/);
});

test('a closed or unknown state reads as closed', async () => {
  for (const state of ['CLOSED', 'WEIRD']) {
    const { exec } = recorder(JSON.stringify({ state, headRefOid: SHA }));
    assert.equal((await createMerger({ exec }).view(pullRefOf(GH, forges, { project: 'o/r' }))).state, 'closed');
  }
});

test('an answer that is not JSON is a one-line refusal', async () => {
  const { exec } = recorder('Not logged in\nrun gh auth login');
  await assert.rejects(createMerger({ exec }).view(pullRefOf(GH, forges, { project: 'o/r' })), (e) => !e.message.includes('\n'));
});

test('GitLab refuses a bad sha without calling the CLI', async () => {
  const { calls, exec } = recorder();
  const ref = pullRefOf(GL, forges, { project: 'g/p' });
  for (const sha of ['--admin', 'abc', undefined, 42]) await assert.rejects(createMerger({ exec }).merge(ref, sha));
  assert.equal(calls.length, 0);
});
