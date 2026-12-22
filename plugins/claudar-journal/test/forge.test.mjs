import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commitRequests, forgeOf } from '../src/forge.mjs';

test('the forge of a remote, ssh or https, with the hosts the environment adds', () => {
  assert.deepEqual(forgeOf('git@gitlab.com:acme/web/app.git', {}), { forge: 'gitlab', project: 'acme/web/app', host: 'gitlab.com' });
  assert.deepEqual(forgeOf('https://github.com/me/app', {}), { forge: 'github', project: 'me/app', host: 'github.com' });
  assert.deepEqual(forgeOf('ssh://git@git.example.com:2222/g/app.git', { GITLAB_HOST: 'https://git.example.com' }), { forge: 'gitlab', project: 'g/app', host: 'git.example.com' });
  assert.deepEqual(forgeOf('git@ghe.example.com:me/app.git', { GH_HOST: 'ghe.example.com' }), { forge: 'github', project: 'me/app', host: 'ghe.example.com' });
  for (const remote of ['git@notgithub.com:me/app.git', 'https://gitlab.com.evil.tld/g/a', 'git@git.example.com:g/app.git', '']) assert.equal(forgeOf(remote, {}), null, remote);
});

test('GitLab without glab: the merge requests of each commit, with the token of that host only', async () => {
  const urls = [];
  const fake = async (url, init) => {
    urls.push([url, init.headers['PRIVATE-TOKEN']]);
    if (url.includes('/commits/bbb/')) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, json: async () => [{ iid: 2432, state: 'merged', web_url: 'u', title: 'Fix' }] };
  };
  const ref = { forge: 'gitlab', project: 'acme/web/app', host: 'gitlab.com' };
  const glab = async () => { throw new Error('ENOENT'); };
  assert.deepEqual(await commitRequests(ref, ['aaa', 'bbb'], { glab, env: { GITLAB_TOKEN: 't' }, fetchImpl: fake }), { aaa: [{ iid: 2432, state: 'merged', url: 'u', title: 'Fix' }], bbb: [] });
  assert.equal(urls[0][0], 'https://gitlab.com/api/v4/projects/acme%2Fweb%2Fapp/repository/commits/aaa/merge_requests');
  assert.equal(urls[0][1], 't');
  assert.deepEqual(await commitRequests(ref, ['aaa'], { glab, env: {}, fetchImpl: fake }), { aaa: [] });
  const own = { glab, env: { GITLAB_TOKEN: 't', GITLAB_HOST: 'git.example.com' }, fetchImpl: fake };
  assert.deepEqual(await commitRequests(ref, ['aaa'], own), { aaa: [] });
  await commitRequests({ ...ref, host: 'git.example.com' }, ['aaa'], own);
  assert.match(urls.at(-1)[0], /^https:\/\/git\.example\.com\/api\/v4\//);
});

test('GitHub: the pull requests of each commit through gh, none when gh fails', async () => {
  const calls = [];
  const exec = async (args) => {
    calls.push(args);
    if (args.at(-1).includes('/bbb/')) throw new Error('404');
    return JSON.stringify([{ number: 7, state: 'closed', merged_at: '2026-12-01', html_url: 'u', title: 'Add' }, { number: 8, state: 'open', merged_at: null, html_url: 'v', title: 'Wip' }]);
  };
  const out = await commitRequests({ forge: 'github', project: 'me/app', host: 'github.com' }, ['aaa', 'bbb'], { exec });
  assert.deepEqual(out, { aaa: [{ iid: 7, state: 'merged', url: 'u', title: 'Add' }, { iid: 8, state: 'opened', url: 'v', title: 'Wip' }], bbb: [] });
  assert.deepEqual(calls[0], ['api', '--hostname', 'github.com', 'repos/me/app/commits/aaa/pulls']);
  await commitRequests({ forge: 'github', project: 'me/app', host: 'ghe.example.com' }, ['aaa'], { exec });
  assert.deepEqual(calls.at(-1), ['api', '--hostname', 'ghe.example.com', 'repos/me/app/commits/aaa/pulls']);
});

test('a self-hosted GitLab keeps its port and path prefix', async () => {
  const env = { GITLAB_TOKEN: 't', GITLAB_HOST: 'https://git.example.com:8443/gitlab' };
  const ref = forgeOf('https://git.example.com:8443/gitlab/g/app.git', env);
  assert.deepEqual(ref, { forge: 'gitlab', project: 'g/app', host: 'git.example.com' });
  assert.deepEqual(forgeOf('git@git.example.com:g/app.git', env), ref);
  const urls = [];
  await commitRequests(ref, ['aaa'], { glab: async () => { throw new Error('ENOENT'); }, env, fetchImpl: async (url) => { urls.push(url); return { ok: false }; } });
  assert.equal(urls[0], 'https://git.example.com:8443/gitlab/api/v4/projects/g%2Fapp/repository/commits/aaa/merge_requests');
});
