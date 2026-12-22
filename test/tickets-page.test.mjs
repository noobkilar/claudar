import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterTickets, ticketGroupOf, sourceNoteOf } from '../web/tickets.js';

const ticket = (extra) => ({ key: 'GH-1', label: 'a#1', repo: 'a', title: 'Fix login', type: 'Issue', source: 'github', status: 'Ouverte', isMine: false, isInSprint: false, ...extra });

test('the picker filters on the text, the status, the sprint and what is mine', () => {
  const list = [ticket(), ticket({ key: 'ABC-2', label: 'ABC-2', title: 'Other', type: 'Bug', source: 'jira', status: 'New', isMine: true, isInSprint: true })];
  const keys = (filters) => filterTickets(list, filters).map((t) => t.key);
  assert.deepEqual(keys({}), ['GH-1', 'ABC-2']);
  assert.deepEqual([keys({ query: 'a#1' }), keys({ query: 'gh-1' }), keys({ query: 'LOGIN' }), keys({ query: 'bug' }), keys({ query: 'new' })], [['GH-1'], ['GH-1'], ['GH-1'], ['ABC-2'], ['ABC-2']]);
  assert.deepEqual([keys({ status: 'jira|New' }), keys({ isMineOnly: true }), keys({ isSprintOnly: true })], [['ABC-2'], ['ABC-2'], ['ABC-2']]);
});

test('past sessions of one repository are not offered on another’s ticket', () => {
  const sessions = ['a', 'a-GH-1', 'a-web-GH-1', 'b', null].map((repo) => ({ repo }));
  const groups = [{ kind: 'ticket', label: 'GH-1', count: 5, sessions }];
  assert.deepEqual(ticketGroupOf(groups, ticket()).sessions.map((s) => s.repo), ['a', 'a-GH-1']);
  assert.equal(ticketGroupOf(groups, ticket()).count, 2);
  assert.equal(ticketGroupOf(groups, ticket({ repo: 'c' })), null);
  assert.equal(ticketGroupOf(groups, ticket({ repo: null })).count, 5);
  assert.equal(ticketGroupOf(groups, ticket({ key: 'GH-9' })), null);
});

test('each failure of a source is said, with its name', () => {
  assert.equal(sourceNoteOf({ source: 'github', why: null }), null);
  for (const why of ['no_cli', 'not_signed_in', 'no_repos', 'network', 'partial', 'http_500']) assert.match(sourceNoteOf({ source: 'github', why }), /^GitHub/, why);
  assert.match(sourceNoteOf({ source: 'jira', why: 'no_credentials' }), /^Jira/);
  assert.match(sourceNoteOf({ source: 'gitlab', why: 'not_signed_in' }), /glab auth login/);
});

test('a repository folder named with special characters is matched as written', () => {
  for (const repo of ['c++', 'a(b', 'x[1']) {
    const groups = [{ kind: 'ticket', label: 'GH-1', count: 3, sessions: [{ repo }, { repo: `${repo}-GH-1` }, { repo: 'other' }] }];
    assert.deepEqual(ticketGroupOf(groups, ticket({ repo })).sessions.map((s) => s.repo), [repo, `${repo}-GH-1`], repo);
  }
});
