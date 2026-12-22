import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMrState } from '../server/mrstate.mjs';
import { createForges } from '../web/forge.js';

const mr = { state: 'opened', title: 'Fix', draft: false, detailed_merge_status: 'not_approved', head_pipeline: { status: 'success' }, web_url: 'u' };

test('reads one MR through glab api, encodes the project, caches it', async () => {
  const calls = [];
  const exec = async (args) => { calls.push(args); return JSON.stringify(mr); };
  const states = createMrState({ exec, ttlMs: 60_000 });
  const s = await states.of({ project: 'acme/product/api', iid: 5092 });
  assert.deepEqual(s, { state: 'opened', title: 'Fix', isDraft: false, mergeStatus: 'not_approved', pipeline: 'success' });
  assert.deepEqual(calls[0], ['api', 'projects/acme%2Fproduct%2Fapi/merge_requests/5092']);
  await states.of({ project: 'acme/product/api', iid: 5092 });
  assert.equal(calls.length, 1);
});

test('glab failing or answering garbage gives null, never throws', async () => {
  const failing = createMrState({ exec: async () => { throw new Error('401'); } });
  assert.equal(await failing.of({ project: 'a/b', iid: 1 }), null);
  const garbage = createMrState({ exec: async () => 'nope' });
  assert.equal(await garbage.of({ project: 'a/b', iid: 1 }), null);
  assert.equal(await garbage.of(null), null);
});

test('ofBranch finds the newest MR of a source branch, then reads its detail', async () => {
  const calls = [];
  const exec = async (args) => {
    calls.push(args);
    return args[1].includes('?') ? JSON.stringify([{ iid: 77, web_url: 'https://gitlab.com/acme/product/spa/-/merge_requests/77' }]) : JSON.stringify(mr);
  };
  const states = createMrState({ exec });
  const s = await states.ofBranch({ project: 'acme/product/spa', branch: 'stories/ABC-1-x' });
  assert.equal(calls[0][1], 'projects/acme%2Fproduct%2Fspa/merge_requests?source_branch=stories%2FABC-1-x&state=all&order_by=updated_at&per_page=1');
  assert.deepEqual(s, { iid: 77, link: 'https://gitlab.com/acme/product/spa/-/merge_requests/77', project: 'acme/product/spa', state: 'opened', title: 'Fix', isDraft: false, mergeStatus: 'not_approved', pipeline: 'success' });
  const none = createMrState({ exec: async () => '[]' });
  assert.equal(await none.ofBranch({ project: 'a/b', branch: 'x' }), null);
});

test('review reads the MR, its approvals and who I am, and fresh skips the cache', async () => {
  const calls = [];
  const exec = async (args) => {
    calls.push(args[1]);
    if (args[1] === 'user') return JSON.stringify({ username: 'dev.acme' });
    if (args[1].endsWith('/approvals')) return JSON.stringify({ approved_by: [{ user: { username: 'GitLabDuo' } }, { user: { username: 'dev.acme' } }] });
    return JSON.stringify({ ...mr, author: { username: 'edsger222' }, blocking_discussions_resolved: false });
  };
  const states = createMrState({ exec });
  const r = await states.review({ project: 'acme/product/api', iid: 5344 });
  assert.deepEqual(r, { title: 'Fix', state: 'opened', isDraft: false, mergeStatus: 'not_approved', pipeline: 'success', author: 'edsger222', link: 'u', approvedBy: ['GitLabDuo', 'dev.acme'], isApprovedByMe: true, hasOpenThreads: true });
  await states.review({ project: 'acme/product/api', iid: 5344 });
  assert.equal(calls.length, 3);
  await states.review({ project: 'acme/product/api', iid: 5344 }, { fresh: true });
  assert.equal(calls.length, 5, 'fresh reads the MR and approvals again, not the user');
});

test('review of an MR that does not exist is null, so its card is dropped', async () => {
  const states = createMrState({ exec: async (args) => { if (args[1] === 'user') return '{"username":"x"}'; throw new Error('404'); } });
  assert.equal(await states.review({ project: 'acme/product/avant', iid: 5335 }), null);
});

test('every glab call names the host, unless it is gitlab.com by default', async () => {
  const hostsAsked = async (forges, ref) => {
    const calls = [];
    const states = createMrState({ exec: async (args) => { calls.push(args); return JSON.stringify(mr); }, forges: () => forges });
    await states.of(ref);
    await states.review(ref);
    return calls.map((args) => (args[1] === '--hostname' ? args[2] : null));
  };
  const own = createForges({ gitlab: { host: 'git.example.com/gitlab' } });
  assert.deepEqual(new Set(await hostsAsked(own, { project: 'g/a', iid: 1 })), new Set(['git.example.com']));
  assert.deepEqual(new Set(await hostsAsked(own, { project: 'g/a', iid: 1, host: 'gitlab.com' })), new Set(['gitlab.com']));
  assert.deepEqual(new Set(await hostsAsked(createForges(), { project: 'g/a', iid: 1 })), new Set([null]));
});

test('two hosts with the same project and number are two merge requests', async () => {
  const calls = [];
  const states = createMrState({ exec: async (args) => { calls.push(args); return JSON.stringify(mr); }, forges: () => createForges({ gitlab: { host: 'git.example.com' } }) });
  await states.of({ project: 'g/a', iid: 1 });
  await states.of({ project: 'g/a', iid: 1, host: 'gitlab.com' });
  assert.equal(calls.length, 2);
});
