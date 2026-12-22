import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DEFAULT_PROFILE, parseProfile } from '../server/profile.mjs';
import { PROFILE_FIELDS, PROFILE_GROUPS } from '../web/profile-fields.js';
import { isMainService, profileRoutes, readProfileView, writeAddonSection, writeProfile } from '../server/profile-edit.mjs';

const fileWith = (text) => {
  const path = join(mkdtempSync(join(tmpdir(), 'claudar-profile-edit-')), 'profile.json');
  if (text !== undefined) writeFileSync(path, typeof text === 'string' ? text : JSON.stringify(text));
  return path;
};
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const fromPage = { headers: { 'sec-fetch-mode': 'cors' } };
const view = (path) => readProfileView({ path, loaded: parseProfile(''), canRestart: true });
const fieldOf = (v, key) => v.fields.find((f) => f.key === key);

test('every profile key is described', () => {
  assert.deepEqual(PROFILE_FIELDS.map((f) => f.key).sort(), [...Object.keys(DEFAULT_PROFILE), 'profileRules'].sort());
  for (const f of PROFILE_FIELDS) assert.ok(PROFILE_GROUPS.some((g) => g.key === f.group), f.key);
});

test('the view shows the raw file, ~ kept', () => {
  const v = view(fileWith({ workspace: '~/code' }));
  assert.equal(fieldOf(v, 'workspace').value, '~/code');
  assert.equal(fieldOf(v, 'workspace').default, '~/projects');
  assert.equal(fieldOf(v, 'jira').value, null);
  assert.equal(v.error, null);
  assert.equal(v.needsRestart, true);
  assert.equal(view(fileWith({})).needsRestart, false);
});

test('unknown keys and sub-keys survive a save', () => {
  const path = fileWith({ mine: 1, jira: { site: 'https://a.example', extra: 2 } });
  writeProfile({ jira: { tokenFile: '~/t' } }, { path });
  assert.deepEqual(read(path), { mine: 1, jira: { site: 'https://a.example', extra: 2, tokenFile: '~/t' } });
});

test('an empty value removes the key', () => {
  const path = fileWith({ workspace: '~/code', ticketPrefixes: ['ABC'], jira: { site: 'https://a.example', tokenFile: '~/t' } });
  writeProfile({ workspace: '', ticketPrefixes: [], jira: { tokenFile: null } }, { path });
  assert.deepEqual(read(path), { jira: { site: 'https://a.example' } });
});

test('switching on with no field keeps the integration, null removes it', () => {
  const path = fileWith({});
  writeProfile({ layerUpdate: {} }, { path });
  assert.deepEqual(read(path), { layerUpdate: {} });
  writeProfile({ layerUpdate: null }, { path });
  assert.deepEqual(read(path), {});
});

test('a bad value writes nothing', () => {
  const path = fileWith({ workspace: '~/code' });
  for (const [values, key] of [
    [{ workspace: '~/x', jira: { site: 'nope' } }, 'jira.site'],
    [{ ticketPrefixes: ['abc'] }, 'ticketPrefixes'],
    [{ ticketSources: ['linear'] }, 'ticketSources'],
    [{ modNoticeEndings: 'x' }, 'modNoticeEndings'],
    [{ apis: { list: 3 } }, 'apis'],
    [{ jira: 'x' }, 'jira'],
    [{ nope: 'x' }, 'nope'],
    [{ jira: { nope: 'x' } }, 'jira.nope'],
  ]) assert.throws(() => writeProfile(values, { path }), (e) => e.code === 'bad_value' && e.key === key, key);
  assert.deepEqual(read(path), { workspace: '~/code' });
});

test('an unreadable file is never overwritten', () => {
  for (const text of ['{ nope', '[1]']) {
    const path = fileWith(text);
    assert.ok(view(path).error, text);
    assert.throws(() => writeProfile({ workspace: '~/x' }, { path }), (e) => e.code === 'unreadable_profile');
    assert.equal(readFileSync(path, 'utf8'), text);
  }
});

test('a symlinked profile stays a link', () => {
  const target = fileWith({});
  const path = join(mkdtempSync(join(tmpdir(), 'claudar-profile-link-')), 'profile.json');
  symlinkSync(target, path);
  writeProfile({ workspace: '~/x' }, { path });
  assert.equal(lstatSync(path).isSymbolicLink(), true);
  assert.equal(read(target).workspace, '~/x');
});

test('a missing file is created with mode 0600', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'claudar-profile-new-')), 'sub', 'profile.json');
  assert.equal(view(path).error, null);
  assert.equal(existsSync(path), false);
  writeProfile({ workspace: '~/x' }, { path });
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test('the routes save, report a bad value and an unreadable file', async () => {
  const path = fileWith({});
  const routes = profileRoutes({ path, loaded: parseProfile(''), isService: async () => true, restart: () => {} });
  const saved = await routes['POST /profile']({ req: fromPage, body: { values: { workspace: '~/code' } } });
  assert.equal(saved.status, undefined);
  assert.equal(saved.json.needsRestart, true);
  assert.equal(saved.json.canRestart, true);
  const bad = await routes['POST /profile']({ req: fromPage, body: { values: { jira: { site: 'nope' } } } });
  assert.equal(bad.status, 400);
  assert.deepEqual([bad.json.code, bad.json.key], ['bad_value', 'jira.site']);
  assert.equal((await routes['POST /profile']({ req: fromPage, body: {} })).status, 400);
  writeFileSync(path, '{ nope');
  const unreadable = await routes['POST /profile']({ req: fromPage, body: { values: { workspace: '~/x' } } });
  assert.deepEqual([unreadable.status, unreadable.json.code], [409, 'unreadable_profile']);
  assert.ok((await routes['GET /profile']()).json.error);
});

test('restart only happens for the service', async () => {
  let restarts = 0;
  const routesOf = (isService) => profileRoutes({ path: fileWith({}), loaded: parseProfile(''), isService: async () => isService, restart: () => { restarts += 1; } });
  const refused = await routesOf(false)['POST /profile/restart']({ req: fromPage });
  assert.deepEqual([refused.status, refused.json.code, restarts], [409, 'not_a_service', 0]);
  assert.equal((await routesOf(true)['POST /profile/restart']({ req: fromPage })).status, 202);
  assert.equal(restarts, 1);
});

test('the main service is the one whose pid systemd names', async () => {
  const exec = async () => ({ stdout: '4242\n' });
  assert.equal(await isMainService({ exec, pid: 4242 }), true);
  assert.equal(await isMainService({ exec, pid: 1 }), false);
  assert.equal(await isMainService({ exec: async () => { throw new Error('no systemctl'); }, pid: 4242 }), false);
});

test('every sub-key of a filled profile is described', () => {
  const filled = JSON.parse(readFileSync(new URL('./fixtures/team-profile.json', import.meta.url), 'utf8'));
  for (const field of PROFILE_FIELDS.filter((f) => f.fields)) {
    const missing = Object.keys(filled[field.key] ?? {}).filter((k) => !field.fields.some((s) => s.key === k));
    assert.deepEqual(missing, [], field.key);
  }
});

test('the group of each repo is a map of names', () => {
  const path = fileWith({});
  writeProfile({ gitlab: { groupOf: { api: 'acme' } } }, { path });
  assert.deepEqual(read(path).gitlab.groupOf, { api: 'acme' });
  assert.throws(() => writeProfile({ gitlab: { groupOf: { api: 3 } } }, { path }), (e) => e.key === 'gitlab.groupOf');
});

test('a session cannot change the profile or restart: only the page can', async () => {
  const path = fileWith({});
  let restarts = 0;
  const routes = profileRoutes({ path, loaded: parseProfile(''), isService: async () => true, restart: () => { restarts += 1; } });
  const script = { headers: {} };
  const saved = await routes['POST /profile']({ req: script, body: { values: { workspace: '~/x' } } });
  const restarted = await routes['POST /profile/restart']({ req: script });
  assert.deepEqual([saved.status, saved.json.code, restarted.status, restarts], [403, 'page_only', 403, 0]);
  assert.deepEqual(read(path), {});
});

test('the Jira site, which receives the token, is https only', () => {
  const path = fileWith({});
  assert.throws(() => writeProfile({ jira: { site: 'http://jira.internal' } }, { path }), (e) => e.key === 'jira.site');
  writeProfile({ browser: { base: 'http://localhost:3000' } }, { path });
});

test('a forge host is saved as one name or a list of them', () => {
  const path = fileWith({});
  writeProfile({ gitlab: { host: 'git.example.com' }, github: { host: ['a.example.com', 'b.example.com'] } }, { path });
  assert.deepEqual(read(path), { gitlab: { host: 'git.example.com' }, github: { host: ['a.example.com', 'b.example.com'] } });
  assert.throws(() => writeProfile({ github: { host: [3] } }, { path }), (e) => e.code === 'bad_value' && e.key === 'github.host');
});

test('the view says when there is no profile file yet', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cl-profile-'));
  const path = join(dir, 'profile.json');
  const loaded = parseProfile('');
  assert.equal(readProfileView({ path, loaded, canRestart: false }).isNew, true);
  assert.equal(readProfileView({ path, loaded, canRestart: false }).workspace, loaded.workspace);
  writeProfile({ rootSpace: 'Maison' }, { path });
  assert.equal(readProfileView({ path, loaded, canRestart: false }).isNew, false);
});

test('a profile install.sh just created is new until the page saves it', () => {
  const path = fileWith({ workspace: '~/projects' });
  const marker = join(dirname(path), 'welcome-pending');
  const loaded = parseProfile('');
  writeFileSync(marker, '');
  assert.equal(readProfileView({ path, loaded, canRestart: false }).isNew, true);
});

test('a save from the page ends the welcome, an addon section does not', async () => {
  const path = fileWith({});
  const marker = join(dirname(path), 'welcome-pending');
  writeFileSync(marker, '');
  writeAddonSection('hello', { key: 1 }, { path });
  assert.equal(existsSync(marker), true);
  const routes = profileRoutes({ path, loaded: parseProfile(''), isService: async () => false });
  const { json } = await routes['POST /profile']({ req: { headers: { 'sec-fetch-mode': 'cors' } }, body: { values: { rootSpace: 'Maison' } } });
  assert.equal(json.isNew, false);
  assert.equal(existsSync(marker), false);
});
