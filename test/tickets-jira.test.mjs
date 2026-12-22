import './team-profile.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ticketsOf, createJiraSource } from '../server/tickets/jira.mjs';
import { ticketStartPrompt } from '../server/tickets/prompt.mjs';

const issue = (key, type, status, cat, summary = 'Corriger le crash') => ({ key, fields: { summary, issuetype: { name: type }, status: { name: status, statusCategory: { key: cat } }, updated: '2026-12-09T12:05:20.846-0500' } });
const credentials = { ATLASSIAN_EMAIL: 'a', ATLASSIAN_TOKEN: 'b' };

test('a Jira issue takes the shape every source gives, with the browse link', () => {
  assert.deepEqual(ticketsOf({ issues: [issue('ABC-1', 'Bug', 'In Development', 'indeterminate')] }, 'https://acme.atlassian.net'), [{
    id: 'jira:ABC-1', source: 'jira', key: 'ABC-1', label: 'ABC-1', repo: null, title: 'Corriger le crash', type: 'Bug', status: 'In Development',
    statusCategory: 'indeterminate', isStarted: true, isMine: true, sprint: null, isInSprint: false, updatedAt: '2026-12-09T17:05:20.846Z', url: 'https://acme.atlassian.net/browse/ABC-1',
  }]);
  assert.deepEqual(ticketsOf({}), []);
});

test('the ticket start prompt lists the profile steps in order, with the ticket key filled in', () => {
  const p = ticketStartPrompt({ source: 'jira', key: 'ABC-42', title: 'Rendre l’écran « Paie » plus rapide !', type: 'Bug', url: 'https://acme.atlassian.net/browse/ABC-42' });
  assert.match(p, /^On commence ABC-42 : Rendre l’écran « Paie » plus rapide !/);
  assert.match(p, /Type Jira : Bug/);
  assert.match(p, /\n1\. Read the ticket ABC-42 in full\.\n2\. Create a worktree for each repo it touches\.$/);
  assert.doesNotMatch(p, /\/ABC-42-/, 'no branch name is imposed');
});

test('the source asks for the developer’s open tickets and says why when it cannot', async () => {
  assert.deepEqual(await createJiraSource({ env: {} }).list(), { tickets: [], why: 'no_credentials' });
  const fetch = async (url, init) => {
    assert.match(url, /\/rest\/api\/3\/search\/jql$/);
    assert.match(JSON.parse(init.body).jql, /assignee = currentUser\(\)/);
    return { ok: true, json: async () => ({ issues: [issue('ABC-2', 'Story', 'Nouveau', 'new')] }) };
  };
  const read = await createJiraSource({ env: credentials, site: 'https://x', fetch }).list();
  assert.deepEqual([read.why, read.tickets[0].id, read.tickets[0].isStarted], [null, 'jira:ABC-2', false]);
  assert.equal((await createJiraSource({ env: credentials, site: 'https://x', fetch: async () => ({ ok: false, status: 401 }) }).list()).why, 'http_401');
  assert.equal((await createJiraSource({ env: credentials, site: 'https://x', fetch: async () => { throw new Error('down'); } }).list()).why, 'network');
});

test('a ticket is in the sprint when one of its sprints is active', () => {
  const issue = (key, sprints) => ({ key, fields: { summary: key, status: { name: 'New', statusCategory: { key: 'new' } }, issuetype: { name: 'Story' }, customfield_10020: sprints } });
  const tickets = ticketsOf({ issues: [
    issue('ABC-1', [{ state: 'closed', name: 'S1' }, { state: 'active', name: 'Sprint 42' }]),
    issue('ABC-2', [{ state: 'future', name: 'S43' }]),
    issue('ABC-3', null),
  ] });
  assert.deepEqual(tickets.map((t) => [t.key, t.isInSprint, t.sprint]), [['ABC-1', true, 'Sprint 42'], ['ABC-2', false, null], ['ABC-3', false, null]]);
});
