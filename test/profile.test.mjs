import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { parseProfile, ticketSource, ticketSourcesOf, publicProfile } from '../server/profile.mjs';

test('no profile file means every integration off and the repos under ~/projects', () => {
  const p = parseProfile('');
  assert.equal(p.workspace, `${homedir()}/projects`);
  assert.deepEqual(p.worktreeRoots, [`${homedir()}/projects`]);
  assert.deepEqual(publicProfile(p).has, { tickets: false, oldLayerUpdate: false, slots: false });
  assert.equal(publicProfile(p).startRepo, null);
});

test('a profile keeps its known keys, expands ~ everywhere and drops what it does not know', () => {
  const p = parseProfile(JSON.stringify({ workspace: '~/code', jira: { site: 'https://x.atlassian.net', tokenFile: '~/.config/j.env' }, surprise: 1 }));
  assert.equal(p.workspace, `${homedir()}/code`);
  assert.equal(p.jira.tokenFile, `${homedir()}/.config/j.env`);
  assert.equal('surprise' in p, false);
  assert.equal(publicProfile(p).has.tickets, true);
  assert.equal('tokenFile' in publicProfile(p), false);
});

test('the layer setting of an older Claudar is reported to the page, and not kept', () => {
  const p = parseProfile(JSON.stringify({ layerUpdate: { composeDir: '~/compose' } }));
  assert.equal('layerUpdate' in p, false);
  assert.equal(publicProfile(p).has.oldLayerUpdate, true);
});

test('the missions of a profile are kept, none by default', () => {
  assert.equal(parseProfile('').missions, null);
  const missions = { build: { excludedRules: ['a.md'], skillsOff: ['x:y'] } };
  assert.deepEqual(parseProfile(JSON.stringify({ missions })).missions, missions);
});

test('ticket keys follow the profile prefixes, else any Jira-shaped key', () => {
  const team = new RegExp(`^${ticketSource(parseProfile(JSON.stringify({ ticketPrefixes: ['ABC', 'QAT', 'bad-one'] })))}$`);
  assert.equal(team.test('ABC-12'), true);
  assert.equal(team.test('XYZ-12'), false);
  const any = new RegExp(`^${ticketSource(parseProfile(''))}$`);
  assert.equal(any.test('ABC-12'), true);
  assert.equal(any.test('abc-12'), false);
});

test('ticket sources default to Jira when its site is set, else none', () => {
  assert.deepEqual(ticketSourcesOf(parseProfile('')), []);
  assert.deepEqual(ticketSourcesOf(parseProfile('{"jira":{"site":"https://x.atlassian.net"}}')), ['jira']);
  assert.deepEqual(ticketSourcesOf(parseProfile('{"ticketSources":["github","linear"]}')), ['github']);
  assert.equal(publicProfile(parseProfile('{"ticketSources":["github"]}')).has.tickets, true);
  assert.equal(publicProfile(parseProfile('')).has.tickets, false);
});

test('forge keys are accepted beside the profile prefixes', () => {
  const re = new RegExp(`^${ticketSource(parseProfile('{"ticketPrefixes":["ABC"],"ticketSources":["github","gitlab"]}'))}$`);
  assert.deepEqual(['ABC-1', 'GH-2', 'GL-3', 'ZZ-4'].map((k) => re.test(k)), [true, true, true, false]);
});

test('an unreadable profile is refused loudly by the parser', () => {
  assert.throws(() => parseProfile('{ not json'));
});

test('apis default resolves', async () => {
  const { apiOf } = await import('../server/profile.mjs');
  const p = parseProfile(JSON.stringify({ apis: { default: 'api', list: { api: { base: 'http://localhost:8083/api' }, other: { base: 'http://x' } } } }));
  assert.deepEqual(apiOf(undefined, p), { name: 'api', base: 'http://localhost:8083/api' });
  assert.equal(apiOf('other', p).base, 'http://x');
  assert.throws(() => apiOf('nope', p), (e) => e.code === 'no_api' && /nope/.test(e.message));
});

test('no default api', async () => {
  const { apiOf } = await import('../server/profile.mjs');
  assert.throws(() => apiOf(undefined, parseProfile('')), (e) => e.code === 'no_api' && /apis\.default/.test(e.message));
  assert.equal(parseProfile('').browser, null);
});

test('qa placeholder expands', async () => {
  const { mkdtempSync, mkdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = mkdtempSync(join((await import('node:os')).tmpdir(), 'claudar-qa-'));
  mkdirSync(join(root, 'acme'));
  mkdirSync(join(root, 'qa'));
  const p = parseProfile(JSON.stringify({ workspace: join(root, 'acme'), apis: { default: 'a', list: { a: { base: 'http://l', identities: { kind: 'login', credentials: 'node <qa>/x.cjs' } } } } }));
  assert.equal(p.apis.list.a.identities.credentials, `node ${join(root, 'qa')}/x.cjs`);
  const missing = parseProfile(JSON.stringify({ workspace: '/nowhere/acme', apis: { default: 'a', list: { a: { base: 'http://l', identities: { credentials: 'node <qa>/x.cjs' } } } } }));
  assert.equal(missing.apis.list.a.identities.credentials, 'node <qa>/x.cjs');
  mkdirSync(join(root, 'acme', 'qa'));
  const inside = parseProfile(JSON.stringify({ workspace: join(root, 'acme'), apis: { default: 'a', list: { a: { base: 'http://l', identities: { credentials: 'node <qa>/x.cjs' } } } } }));
  assert.equal(inside.apis.list.a.identities.credentials, `node ${join(root, 'acme', 'qa')}/x.cjs`);
});
