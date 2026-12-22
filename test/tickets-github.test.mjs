import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGithubSource } from '../server/tickets/github.mjs';
import { forgeRepos } from '../server/tickets/repos.mjs';
import { createForges } from '../web/forge.js';

const repo = (name) => ({ repo: name, forge: 'github', host: 'github.com', project: `a/${name}` });
const found = (name, number, updatedAt = '2026-12-01T00:00:00Z') => ({ number, title: `T${number}`, url: `https://github.com/a/${name}/issues/${number}`, updatedAt, assignees: [], repository: { name, nameWithOwner: `a/${name}` } });
const reposOfCall = (args) => args.filter((_, i) => args[i - 1] === '--repo');
const fail = (props) => { throw Object.assign(new Error('failed'), props); };

test('issues of the workspace repositories are listed, the assigned ones marked mine', async () => {
  const calls = [];
  const exec = async (file, args, options) => {
    calls.push([file, args.join(' '), options.env]);
    return JSON.stringify(args.includes('--assignee') ? [found('c', 2)] : [found('b', 1)]);
  };
  const res = await createGithubSource({ repos: async () => [repo('b'), repo('c')], exec }).list();
  const search = 'search issues --repo a/b --repo a/c --state open --sort updated --limit 100 --json number,title,url,updatedAt,assignees,repository,state';
  assert.deepEqual(calls, [['gh', search, { GH_HOST: 'github.com' }], ['gh', `${search} --assignee @me`, { GH_HOST: 'github.com' }]]);
  assert.equal(res.why, null);
  assert.deepEqual(res.tickets.map((t) => [t.id, t.isMine]), [['github:github.com/a/b#1', false], ['github:github.com/a/c#2', true]]);
  assert.deepEqual(res.tickets[0], {
    id: 'github:github.com/a/b#1', source: 'github', key: 'GH-1', label: 'b#1', repo: 'b', title: 'T1', type: 'Issue', status: 'Ouverte', statusCategory: 'new',
    isStarted: false, isMine: false, sprint: null, isInSprint: false, updatedAt: '2026-12-01T00:00:00.000Z', url: 'https://github.com/a/b/issues/1',
  });
});

test('a failed grouped search is retried one repository at a time', async () => {
  const exec = async (file, args) => {
    const asked = reposOfCall(args);
    if (asked.length > 1 || asked[0] === 'a/gone') fail({ code: 1, stderr: 'Invalid search query' });
    return JSON.stringify([found('b', 1)]);
  };
  const res = await createGithubSource({ repos: async () => [repo('b'), repo('gone')], exec }).list();
  assert.deepEqual([res.why, res.tickets.map((t) => t.key)], ['partial', ['GH-1']]);
});

test('a missing or signed-out gh is said at once, without retrying', async () => {
  for (const [props, why] of [[{ code: 'ENOENT' }, 'no_cli'], [{ code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login' }, 'not_signed_in']]) {
    let calls = 0;
    const exec = async () => { calls += 1; fail(props); };
    assert.deepEqual(await createGithubSource({ repos: async () => [repo('b'), repo('c')], exec }).list(), { tickets: [], why });
    assert.ok(calls <= 2, why);
  }
});

test('no GitHub repository means no call', async () => {
  const exec = async () => assert.fail('called');
  assert.deepEqual(await createGithubSource({ repos: async () => [{ ...repo('b'), forge: 'gitlab' }], exec }).list(), { tickets: [], why: 'no_repos' });
});

test('folders without origin, on an unknown host or on a project already listed are dropped', async () => {
  const remotes = { one: 'git@github.com:a/b.git', two: 'https://github.com/a/b', lost: 'git@example.org:a/c.git', lab: 'git@gitlab.com:g/s/p.git' };
  const remoteOf = async (dir) => remotes[dir] ?? fail({ code: 2 });
  const repos = await forgeRepos({ names: ['bare', 'lab', 'lost', 'one', 'two'], dirOf: (n) => n, forges: createForges(), remoteOf });
  assert.deepEqual(repos, [{ repo: 'lab', forge: 'gitlab', host: 'gitlab.com', project: 'g/s/p' }, { repo: 'one', forge: 'github', host: 'github.com', project: 'a/b' }]);
});

test('asking for every state reads closed issues too, each with its own status', async () => {
  const calls = [];
  const exec = async (file, args) => { calls.push(args.join(' ')); return JSON.stringify([{ ...found('b', 1), state: 'closed' }]); };
  const res = await createGithubSource({ repos: async () => [repo('b')], exec }).list({ isAll: true });
  assert.match(calls[0], /--state all /);
  assert.deepEqual([res.tickets[0].status, res.tickets[0].statusCategory], ['Fermée', 'done']);
});
