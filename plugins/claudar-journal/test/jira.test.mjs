import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchIssue, jiraCredentials, jiraSettings, ticketKey } from '../src/jira.mjs';

const SITE = 'https://example.atlassian.net';

function profileWith(content) {
  const file = join(mkdtempSync(join(tmpdir(), 'cj-profile-')), 'profile.json');
  if (content !== undefined) writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  return file;
}

test('Jira settings come from the Claudar profile: site, token file, and the first ticket prefix', () => {
  const file = profileWith({ jira: { site: `${SITE}/`, tokenFile: '~/.config/claudar/jira.env' }, ticketPrefixes: ['ABC', 'XYZ'] });
  assert.deepEqual(jiraSettings(file), { site: SITE, tokenFile: join(homedir(), '.config/claudar/jira.env'), project: 'ABC' });
});

test('with no profile, no jira block or an unreadable profile, Jira is off', () => {
  const off = { site: null, tokenFile: null, project: null };
  assert.deepEqual(jiraSettings(profileWith()), off);
  assert.deepEqual(jiraSettings(profileWith({ jira: null, ticketPrefixes: null })), off);
  assert.deepEqual(jiraSettings(profileWith('{ not json')), off);
  assert.deepEqual(jiraSettings(profileWith({ jira: { site: 'http://plain.example' } })), off);
});

test('a bare number takes the default project, a key is upper-cased, anything else is refused', () => {
  assert.equal(ticketKey('8869', 'ABC'), 'ABC-8869');
  assert.equal(ticketKey('8869', null), null);
  assert.equal(ticketKey(' abc-12 ', null), 'ABC-12');
  assert.equal(ticketKey('XYZ-3', 'ABC'), 'XYZ-3');
  assert.equal(ticketKey('<script>', 'ABC'), null);
});

test('credentials come from the environment first, then from the token file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cj-jira-'));
  writeFileSync(join(dir, 't.env'), 'ATLASSIAN_EMAIL=a@b.c\nATLASSIAN_TOKEN="tok"\n');
  assert.deepEqual(jiraCredentials({}, join(dir, 't.env')), { email: 'a@b.c', token: 'tok' });
  assert.deepEqual(jiraCredentials({ ATLASSIAN_EMAIL: 'x@y.z', ATLASSIAN_TOKEN: 'env' }, join(dir, 't.env')), { email: 'x@y.z', token: 'env' });
  assert.equal(jiraCredentials({}, join(dir, 'none.env')), null);
  assert.equal(jiraCredentials({}, null), null);
});

test('an issue is read over REST with basic auth, and a missing one is null', async () => {
  const calls = [];
  const fake = async (url, init) => {
    calls.push([url, init.headers.authorization]);
    if (url.includes('ABC-404')) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ key: 'ABC-1', fields: { summary: 'Liste V3', status: { name: 'In Development' }, assignee: { displayName: 'Ada' } }, changelog: { histories: [] } }) };
  };
  const creds = { email: 'a@b.c', token: 'tok' };
  const issue = await fetchIssue('ABC-1', { creds, site: SITE, fetchImpl: fake });
  assert.deepEqual([issue.title, issue.current, issue.assignee], ['Liste V3', 'In Development', 'Ada']);
  assert.ok(calls[0][0].startsWith(`${SITE}/rest/api/3/issue/ABC-1?`));
  assert.equal(calls[0][1], `Basic ${Buffer.from('a@b.c:tok').toString('base64')}`);
  assert.equal(await fetchIssue('ABC-404', { creds, site: SITE, fetchImpl: fake }), null);
});

test('titles are searched a hundred keys at a time, and a key Jira does not know maps to null', async () => {
  const { searchTitles } = await import('../src/jira.mjs');
  const urls = [];
  const fake = async (url) => {
    urls.push(decodeURIComponent(url));
    const keys = /key in \(([^)]*)\)/.exec(decodeURIComponent(url))[1].split(',').map((k) => k.trim());
    return { ok: true, status: 200, json: async () => ({ issues: keys.filter((k) => k !== 'ABC-0').map((k) => ({ key: k, fields: { summary: `title ${k}` } })) }) };
  };
  const keys = ['ABC-0', ...Array.from({ length: 120 }, (_, i) => `ABC-${i + 1}`)];
  const titles = await searchTitles(keys, { creds: { email: 'a', token: 'b' }, site: SITE, fetchImpl: fake });
  assert.equal(urls.length, 2);
  assert.ok(urls.every((u) => u.startsWith(`${SITE}/rest/api/3/search/jql?`)));
  assert.equal(titles['ABC-7'], 'title ABC-7');
  assert.equal(titles['ABC-0'], null);
  assert.equal(Object.keys(titles).length, 121);
});
