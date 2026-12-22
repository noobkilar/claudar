import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGithubState } from '../server/githubstate.mjs';
import { createForges } from '../web/forge.js';
import { createForgeState } from '../server/forgestate.mjs';

const PR = {
  number: 7, title: 'Add it', state: 'OPEN', isDraft: false, mergeStateStatus: 'CLEAN', url: 'https://github.com/me/app/pull/7', author: { login: 'ada' },
  statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }], latestReviews: [{ state: 'APPROVED', author: { login: 'me' } }],
};
const threadsOf = (...resolved) => JSON.stringify({ data: { repository: { pullRequest: { reviewThreads: { nodes: resolved.map((isResolved) => ({ isResolved })) } } } } });
const ghWith = (pr, threads = () => threadsOf()) => async (args) => {
  if (args[0] === 'api' && args[1] === 'graphql') return threads(args);
  if (args[0] === 'api') return JSON.stringify({ login: 'me' });
  return JSON.stringify(args[1] === 'list' ? [pr] : pr);
};


test('a pull request reads in the shape a merge request has', async () => {
  const review = await createGithubState({ exec: ghWith(PR) }).review({ project: 'me/app', iid: 7 });
  assert.deepEqual(review, {
    title: 'Add it', state: 'opened', isDraft: false, mergeStatus: 'clean', pipeline: 'success', author: 'ada', link: PR.url,
    approvedBy: ['me'], isApprovedByMe: true, hasOpenThreads: false,
  });
});

test('checks: one failure wins, then anything unfinished, none means no pipeline', async () => {
  const pipelineOf = async (statusCheckRollup) => (await createGithubState({ exec: ghWith({ ...PR, statusCheckRollup }) }).of({ project: 'me/app', iid: 7 })).pipeline;
  assert.equal(await pipelineOf([{ status: 'IN_PROGRESS' }, { status: 'COMPLETED', conclusion: 'FAILURE' }]), 'failed');
  assert.equal(await pipelineOf([{ status: 'IN_PROGRESS' }, { state: 'SUCCESS' }]), 'running');
  assert.equal(await pipelineOf([]), null);
});

test('the pull request of a branch, and null when gh fails', async () => {
  const found = await createGithubState({ exec: ghWith(PR) }).ofBranch({ project: 'me/app', branch: 'x' });
  assert.equal(found.iid, 7);
  assert.equal(found.forge, 'github');
  assert.equal(found.link, PR.url);
  const failing = createGithubState({ exec: async () => { throw new Error('401'); } });
  assert.equal(await failing.of({ project: 'me/app', iid: 7 }), null);
  assert.equal(await failing.review({ project: 'me/app', iid: 7 }), null);
});

test('each reference goes to its own forge', async () => {
  const reader = (name) => ({ of: async () => name, ofBranch: async () => name, review: async () => name });
  const states = createForgeState({ gitlab: reader('glab'), github: reader('gh') });
  assert.equal(await states.of({ forge: 'github' }), 'gh');
  assert.equal(await states.of({ project: 'g/app' }), 'glab');
});

test('an unresolved review thread is an open thread, and a failed read says none', async () => {
  const reviewWith = (threads) => createGithubState({ exec: ghWith(PR, threads) }).review({ project: 'me/app', iid: 7 });
  assert.equal((await reviewWith(() => threadsOf(true, false))).hasOpenThreads, true);
  assert.equal((await reviewWith(() => threadsOf(true, true))).hasOpenThreads, false);
  const failed = await reviewWith(() => { throw new Error('rate limit'); });
  assert.equal(failed.hasOpenThreads, false);
  assert.equal(failed.title, 'Add it');
});

test('an enterprise host goes into every gh call', async () => {
  const calls = [];
  const exec = ghWith(PR);
  const states = createGithubState({ exec: async (args) => { calls.push(args.join(' ')); return exec(args); }, forges: () => createForges({ github: { host: 'ghe.example.com' } }) });
  await states.review({ project: 'me/app', iid: 7 });
  assert.equal(calls.length, 3);
  for (const call of calls) assert.match(call, /--repo ghe\.example\.com\/me\/app|--hostname ghe\.example\.com/);
});
