import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { commitRequests, forgeOf } from '../src/forge.mjs';
import { forgeKey, issueRef, readIssue, refreshIssues } from '../src/issues.mjs';
import { forgeSettings } from '../src/profile.mjs';

const missing = async () => { throw Object.assign(new Error('spawn glab ENOENT'), { code: 'ENOENT' }); };
const temp = () => mkdtempSync(join(tmpdir(), 'dj-issues-'));

test('the profile names the forge hosts, none when unreadable', () => {
  const path = join(temp(), 'profile.json');
  writeFileSync(path, JSON.stringify({ gitlab: { host: 'https://git.example.com:8443/gitlab' }, github: { host: 'ghe.example.com' } }));
  assert.deepEqual(forgeSettings(path), { gitlab: 'https://git.example.com:8443/gitlab', github: 'ghe.example.com' });
  assert.deepEqual(forgeSettings(join(temp(), 'none.json')), { gitlab: undefined, github: undefined });
});

test('the profile hosts name the forge of a remote', () => {
  const hosts = { gitlab: 'https://git.example.com:8443/gitlab', github: ['ghe.example.com'] };
  assert.deepEqual(forgeOf('https://git.example.com:8443/gitlab/g/app.git', {}, hosts), { forge: 'gitlab', project: 'g/app', host: 'git.example.com' });
  assert.deepEqual(forgeOf('git@git.example.com:g/app.git', {}, hosts), { forge: 'gitlab', project: 'g/app', host: 'git.example.com' });
  assert.deepEqual(forgeOf('git@ghe.example.com:me/app.git', {}, hosts), { forge: 'github', project: 'me/app', host: 'ghe.example.com' });
  assert.deepEqual(forgeOf('git@github.com:me/app.git', {}, hosts), { forge: 'github', project: 'me/app', host: 'github.com' });
});

test('GitLab merge requests go through glab, at the profile address', async () => {
  const calls = [];
  const glab = async (args) => { calls.push(args); return JSON.stringify([{ iid: 3, state: 'merged', web_url: 'u', title: 'Fix' }]); };
  const ref = { forge: 'gitlab', project: 'g/app', host: 'git.example.com' };
  const out = await commitRequests(ref, ['aaa'], { glab, env: {}, hosts: { gitlab: 'git.example.com:8443' } });
  assert.deepEqual(out, { aaa: [{ iid: 3, state: 'merged', url: 'u', title: 'Fix' }] });
  assert.deepEqual(calls, [['api', '--hostname', 'git.example.com:8443', 'projects/g%2Fapp/repository/commits/aaa/merge_requests']]);
});

test('without glab nor token, GitLab yields nothing and no error', async () => {
  const ref = { forge: 'gitlab', project: 'g/app', host: 'gitlab.com' };
  assert.deepEqual(await commitRequests(ref, ['aaa'], { glab: missing, env: {} }), { aaa: [] });
  assert.equal(await readIssue(ref, 4, { glab: missing, env: {} }), null);
});

test('a GitLab token in the environment does not follow glab to another host', async () => {
  const envs = [];
  const glab = async (args, env) => { envs.push(env.GITLAB_TOKEN); return '[]'; };
  const env = { GITLAB_TOKEN: 't' };
  const hosts = { gitlab: 'git.example.com' };
  await commitRequests({ forge: 'gitlab', project: 'g/app', host: 'gitlab.com' }, ['aaa'], { glab, env, hosts });
  await commitRequests({ forge: 'gitlab', project: 'g/app', host: 'git.example.com' }, ['aaa'], { glab, env, hosts });
  assert.deepEqual(envs, [undefined, 't']);
});

test('a GH or GL key is a forge issue, any other key is not', () => {
  assert.deepEqual(forgeKey('GH-12'), { forge: 'github', number: 12 });
  assert.deepEqual(forgeKey('GL-3'), { forge: 'gitlab', number: 3 });
  for (const key of ['GH-0', 'ABC-12', 'GHX-1', null]) assert.equal(forgeKey(key), null, String(key));
});

test('a GitHub Enterprise issue through gh: title, state, assignee and when it closed', async () => {
  const calls = [];
  const gh = async (args) => {
    calls.push(args);
    return JSON.stringify({ title: 'Add', state: 'CLOSED', closedAt: '2026-12-02T10:00:00Z', url: 'https://ghe.example.com/me/app/issues/12', assignees: [{ login: 'dev', name: 'Dev One' }] });
  };
  const ref = { forge: 'github', project: 'me/app', host: 'ghe.example.com' };
  const { fetchedAt, ...entry } = await readIssue(ref, 12, { gh });
  assert.deepEqual(entry, { title: 'Add', assignee: 'Dev One', current: 'Closed', transitions: [{ from: 'Open', to: 'Closed', at: '2026-12-02T10:00:00.000Z' }], url: 'https://ghe.example.com/me/app/issues/12', ref });
  assert.deepEqual(calls, [['issue', 'view', '12', '--repo', 'ghe.example.com/me/app', '--json', 'title,state,closedAt,url,assignees']]);
  assert.equal(await readIssue(ref, 12, { gh: missing }), null);
});

test('a GitLab issue through glab', async () => {
  const glab = async (args) => {
    assert.deepEqual(args, ['api', '--hostname', 'gitlab.com', 'projects/g%2Fapp/issues/4']);
    return JSON.stringify({ title: 'Bug', state: 'opened', closed_at: null, web_url: 'javascript:alert(1)', assignees: [] });
  };
  const entry = await readIssue({ forge: 'gitlab', project: 'g/app', host: 'gitlab.com' }, 4, { glab, env: {} });
  assert.deepEqual([entry.title, entry.current, entry.transitions, entry.url, entry.assignee], ['Bug', 'Open', [], null, null]);
});

test('the repository of an issue: the block repo first, else the only candidate', () => {
  const repos = { '/w/app': { repo: 'app', remote: 'git@github.com:me/app.git' }, '/w/other': { repo: 'other', remote: 'git@github.com:me/other.git' } };
  const look = (cwd) => repos[cwd] ?? null;
  const refOf = (remote) => forgeOf(remote, {});
  const find = (places) => issueRef(places, 'github', { look, refOf })?.project ?? null;
  assert.equal(find([{ repo: 'other', cwds: ['/w/app', '/w/other'] }]), 'me/other');
  assert.equal(find([{ repo: 'gone-worktree', cwds: ['/w/gone', '/w/app'] }]), 'me/app');
  assert.equal(find([{ repo: 'gone-worktree', cwds: ['/w/app', '/w/other'] }]), null);
  assert.equal(issueRef([{ repo: 'app', cwds: ['/w/app'] }], 'gitlab', { look, refOf }), null);
});

test('a fresh entry is not read again, a stale one is, and a failure keeps it', async () => {
  const ref = { forge: 'github', project: 'me/app', host: 'github.com' };
  const now = Date.parse('2026-12-10T12:00:00Z');
  const statuses = { 'GH-1': { title: 'fresh', ref, fetchedAt: '2026-12-10T11:59:00Z' }, 'GH-2': { title: 'stale', ref, fetchedAt: '2026-12-10T10:00:00Z' } };
  const read = [];
  const written = [];
  const gh = async (args) => { read.push(args[2]); return JSON.stringify({ title: 'new', state: 'OPEN' }); };
  const wanted = [{ ticket: 'GH-1', places: [] }, { ticket: 'GH-2', places: [] }, { ticket: 'ABC-1', places: [] }];
  await refreshIssues(wanted, { statuses, write: (t, e) => written.push([t, e.title]), gh, now });
  assert.deepEqual([read, written], [['2'], [['GH-2', 'new']]]);
  await refreshIssues(wanted, { statuses, write: () => assert.fail('nothing to write'), gh: missing, now });
});

test('a built day carries the GitHub issue title and state read by gh', { skip: process.platform === 'win32' }, async () => {
  const root = temp();
  const repo = join(root, 'app');
  const bin = join(root, 'bin');
  for (const dir of [repo, bin, join(root, 'activity'), join(root, 'projects', 'p')]) mkdirSync(dir, { recursive: true });
  execFileSync('git', ['-C', repo, 'init', '-q']);
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'git@ghe.example.com:me/app.git']);
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\necho '{"title":"Add","state":"OPEN","url":"https://ghe.example.com/me/app/issues/9"}'\n`);
  chmodSync(join(bin, 'gh'), 0o755);
  writeFileSync(join(root, 'profile.json'), JSON.stringify({ github: { host: 'ghe.example.com' } }));
  const session = 's1';
  const line = (at) => JSON.stringify({ at, session, event: 'UserPromptSubmit', repo: 'app', branch: 'stories/GH-9-x', ticket: 'GH-9' });
  writeFileSync(join(root, 'activity', '2026-10-22.jsonl'), [line('2026-10-22T14:00:00Z'), line('2026-10-22T14:10:00Z')].join('\n'));
  writeFileSync(join(root, 'projects', 'p', `${session}.jsonl`), JSON.stringify({ type: 'user', timestamp: '2026-10-22T14:00:00Z', cwd: repo, message: { role: 'user', content: 'go' } }));
  Object.assign(process.env, { PATH: `${bin}${delimiter}${process.env.PATH}`, CLAUDAR_JOURNAL_DIR: join(root, 'journal'), CLAUDAR_JOURNAL_ACTIVITY_DIR: join(root, 'activity'), CLAUDE_PROJECTS_DIR: join(root, 'projects'), CLAUDAR_JOURNAL_EMAIL: 'dev@example.com', CLAUDAR_JOURNAL_SOURCES_DIR: join(root, 'sources'), CLAUDAR_JOURNAL_CONFIG: join(root, 'config.json'), CLAUDAR_PROFILE: join(root, 'profile.json') });
  const { buildFor, forgeIssue } = await import('../src/build.mjs');
  const model = await buildFor('2026-10-22', 'UTC');
  assert.deepEqual([model.tickets['GH-9'].title, model.tickets['GH-9'].current, model.tickets['GH-9'].url], ['Add', 'Open', 'https://ghe.example.com/me/app/issues/9']);
  assert.equal((await forgeIssue('GH-9', 'UTC')).title, 'Add');
});
