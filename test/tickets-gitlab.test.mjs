import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGitlabSource } from '../server/tickets/gitlab.mjs';

const repo = (name) => ({ repo: name, forge: 'gitlab', host: 'gitlab.com', project: `g/${name}` });
const issue = (name, iid) => ({ iid, title: `T${iid}`, web_url: `https://gitlab.com/g/${name}/-/issues/${iid}`, updated_at: '2026-12-01T00:00:00.000Z' });

test('issues of each project are listed, the assigned ones marked mine', async () => {
  const calls = [];
  const exec = async (file, args) => {
    calls.push(args.join(' '));
    if (args.at(-1) === 'user') return '{"username":"sam x"}';
    const name = args.at(-1).split('%2F')[1].split('/')[0];
    return JSON.stringify(args.at(-1).includes('assignee_username') ? [issue(name, 4)] : [issue(name, 3)]);
  };
  const res = await createGitlabSource({ repos: async () => [repo('b'), repo('c')], exec }).list();
  assert.deepEqual(calls.filter((c) => c.endsWith(' user')), ['api --hostname gitlab.com user']);
  const list = 'api --hostname gitlab.com projects/g%2Fb/issues?state=opened&order_by=updated_at&per_page=100';
  assert.ok(calls.includes(list));
  assert.ok(calls.includes(`${list}&scope=all&assignee_username=sam%20x`));
  assert.equal(res.why, null);
  assert.deepEqual(res.tickets.filter((t) => t.repo === 'b').map((t) => [t.key, t.isMine]), [['GL-3', false], ['GL-4', true]]);
  assert.deepEqual(res.tickets[0], {
    id: 'gitlab:gitlab.com/g/b#3', source: 'gitlab', key: 'GL-3', label: 'b#3', repo: 'b', title: 'T3', type: 'Issue', status: 'Ouverte', statusCategory: 'new',
    isStarted: false, isMine: false, sprint: null, isInSprint: false, updatedAt: '2026-12-01T00:00:00.000Z', url: 'https://gitlab.com/g/b/-/issues/3',
  });
});

test('one project failing keeps the others', async () => {
  const exec = async (file, args) => {
    if (args.at(-1) === 'user') return '{"username":"sam"}';
    if (args.at(-1).includes('g%2Fgone')) throw Object.assign(new Error('failed'), { code: 1, stderr: 'HTTP 404' });
    return JSON.stringify([issue('b', 3)]);
  };
  const res = await createGitlabSource({ repos: async () => [repo('b'), repo('gone')], exec }).list();
  assert.deepEqual([res.why, res.tickets.map((t) => t.key)], ['partial', ['GL-3']]);
});

test('a missing glab and no GitLab repository are said', async () => {
  const exec = async () => { throw Object.assign(new Error('spawn glab ENOENT'), { code: 'ENOENT' }); };
  assert.deepEqual(await createGitlabSource({ repos: async () => [repo('b')], exec }).list(), { tickets: [], why: 'no_cli' });
  assert.deepEqual(await createGitlabSource({ repos: async () => [], exec }).list(), { tickets: [], why: 'no_repos' });
});
