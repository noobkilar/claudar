import './tmp.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SECRET = 'test-secret';
let server;
let port;
let root;

before(async () => {
  root = mkdtempSync(join(tmpdir(), 'dj-server-'));
  Object.assign(process.env, { CLAUDAR_JOURNAL_DIR: join(root, 'journal'), CLAUDAR_JOURNAL_ACTIVITY_DIR: join(root, 'activity'), CLAUDE_PROJECTS_DIR: join(root, 'projects'), CLAUDAR_JOURNAL_EMAIL: 'dev@example.com', CLAUDAR_JOURNAL_SOURCES_DIR: join(root, 'sources'), CLAUDAR_JOURNAL_CONFIG: join(root, 'config.json'), CLAUDAR_PROFILE: join(root, 'profile.json'), CLAUDAR_STATE_DIR: join(root, 'state'), ATLASSIAN_EMAIL: '', ATLASSIAN_TOKEN: '' });
  mkdirSync(process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR, { recursive: true });
  writeFileSync(process.env.CLAUDAR_PROFILE, JSON.stringify({ jira: { site: 'https://example.atlassian.net', tokenFile: join(root, 'no-token.env') }, ticketPrefixes: ['ABC'] }));
  const line = (at) => JSON.stringify({ at, session: 's1', event: 'UserPromptSubmit', repo: 'api', branch: 'main', ticket: null });
  writeFileSync(join(process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR, '2026-10-22.jsonl'), [line('2026-10-22T14:00:00Z'), line('2026-10-22T14:10:00Z')].join('\n'));
  const { startServer } = await import('../src/server.mjs');
  server = await startServer({ port: 0, timeZone: 'America/Toronto', secret: SECRET });
  port = server.address().port;
});

after(() => server.close());

function call(method, path, body, host = `127.0.0.1:${port}`) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { host, 'content-type': 'application/json', 'x-claudar-secret': SECRET } }, (res) => {
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test('days lists the days with an activity log', async () => {
  assert.deepEqual((await call('GET', '/api/days')).body, { days: ['2026-10-22'] });
});

test('a day is built on request', async () => {
  const { status, body } = await call('GET', '/api/day/2026-10-22');
  assert.equal(status, 200);
  assert.equal(body.lanes[0].blocks[0].activeMinutes, 10);
});

test('a day with no log is a 404', async () => {
  assert.equal((await call('GET', '/api/day/2026-10-01')).status, 404);
});

test('an answer is stored and the rebuilt day carries it', async () => {
  const target = 'block:s1~2026-10-22T14:00:00Z';
  const { status, body } = await call('POST', '/api/answer', { day: '2026-10-22', target, kind: 'ticket', value: 'ABC-77' });
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.day.lanes[0].blocks[0].ticket, 'ABC-77');
});

test('a report is appended', async () => {
  assert.equal((await call('POST', '/api/report', { kind: 'bug', title: 'x' })).status, 200);
  assert.equal(readFileSync(join(root, 'journal', 'reports.jsonl'), 'utf8').trim().split('\n').length, 1);
  const { body } = await call('GET', '/api/reports');
  assert.equal(body.reports.length, 1);
  assert.equal(body.reports[0].title, 'x');
});

test('a request for another host is refused', async () => {
  assert.equal((await call('GET', '/api/days', null, 'evil.example:80')).status, 403);
});

test('a write from another site is refused', async () => {
  const post = (headers) =>
    new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, method: 'POST', path: '/api/answer', headers: { host: `127.0.0.1:${port}`, 'x-claudar-secret': SECRET, ...headers } }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      });
      req.on('error', reject);
      req.end(JSON.stringify({ day: '2026-10-22', target: 'hole:x', kind: 'ignore' }));
    });
  assert.equal(await post({ 'content-type': 'text/plain' }), 415);
  assert.equal(await post({ 'content-type': 'application/json', origin: 'https://evil.example' }), 403);
  assert.equal(await post({ 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' }), 403);
  assert.equal(await post({ 'content-type': 'application/json', origin: `http://127.0.0.1:${port}` }), 200);
});

test('a read from another site is refused', async () => {
  const status = await new Promise((resolve) => {
    request({ host: '127.0.0.1', port, path: '/api/day/2026-10-22', headers: { host: `127.0.0.1:${port}`, 'x-claudar-secret': SECRET, 'sec-fetch-site': 'cross-site' } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).end();
  });
  assert.equal(status, 403);
});

test('a report keeps the time the server received it', async () => {
  await call('POST', '/api/report', { kind: 'bug', title: 'y', at: '1999-01-01T00:00:00Z' });
  const { body } = await call('GET', '/api/reports');
  assert.notEqual(body.reports[0].at, '1999-01-01T00:00:00Z');
});

test('a body over the limit is refused', async () => {
  const status = await new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: '/api/report', headers: { host: `127.0.0.1:${port}`, 'x-claudar-secret': SECRET, 'content-type': 'application/json' } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', () => resolve('closed'));
    req.end(JSON.stringify({ title: 'x'.repeat(200 * 1024) }));
  });
  assert.ok(status === 400 || status === 413 || status === 'closed', String(status));
});

test('the day says which time zone its hours are in', async () => {
  assert.equal((await call('GET', '/api/day/2026-10-22')).body.timeZone, 'America/Toronto');
});

test('find lists the moments a ticket was worked on, and refuses a malformed ticket', async () => {
  const { body } = await call('GET', '/api/find?ticket=ABC-1');
  assert.equal(body.ticket, 'ABC-1');
  assert.ok(Array.isArray(body.days));
  assert.equal((await call('GET', '/api/find?ticket=%3Cscript%3E')).status, 400);
});

test('conversation reads a session over a window, and refuses a malformed session or window', async () => {
  const ok = await call('GET', '/api/conversation?session=aaaaaaaa-0000-0000-0000-000000000001&from=2026-10-22T14:00:00Z&to=2026-10-22T15:00:00Z');
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { entries: [], truncated: false });
  assert.equal((await call('GET', '/api/conversation?session=..%2F..%2Fetc&from=2026-10-22T14:00:00Z&to=2026-10-22T15:00:00Z')).status, 400);
  assert.equal((await call('GET', '/api/conversation?session=aaaaaaaa-0000-0000-0000-000000000001&from=soon&to=later')).status, 400);
});

test('tickets lists the recent tickets; jira refuses a malformed key and says when no token is set', async () => {
  assert.ok(Array.isArray((await call('GET', '/api/tickets')).body.tickets));
  assert.equal((await call('GET', '/api/jira/%3Cx%3E')).status, 400);
  const noToken = await call('GET', '/api/jira/ABC-1');
  assert.equal(noToken.status, 501);
  assert.match(noToken.body.error, /no-token\.env/);
});

test('settings carry the Jira site and default project from the Claudar profile, never the token', async () => {
  const { body } = await call('GET', '/api/settings');
  assert.deepEqual(body.jira, { site: 'https://example.atlassian.net', project: 'ABC' });
});

test('ticket-graph refuses a malformed ticket or a relative repository path', async () => {
  assert.equal((await call('GET', '/api/ticket-graph?ticket=x&repos=/tmp')).status, 400);
  assert.equal((await call('GET', '/api/ticket-graph?ticket=ABC-1&repos=..%2Fetc')).status, 400);
  const ok = await call('GET', '/api/ticket-graph?ticket=ABC-1&repos=' + encodeURIComponent(root));
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.repos.map((r) => r.rows.length), [0]);
});

test('settings are read and written, never giving back the iCal address', async () => {
  const saved = await call('POST', '/api/settings', { language: 'en', calendarIcs: 'https://cal/secret.ics' });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.language, 'en');
  assert.equal(saved.body.calendarIcsSet, true);
  assert.equal(JSON.stringify(saved.body).includes('secret'), false);
  assert.equal((await call('GET', '/api/settings')).body.language, 'en');
  assert.equal((await call('POST', '/api/settings', { workHours: { start: '25:00', end: '26:00' } })).status, 400);
  await call('POST', '/api/settings', { language: 'fr', calendarIcs: '' });
});

test('the ledger of a day lists its sessions', async () => {
  const { status, body } = await call('GET', '/api/ledger/2026-10-22');
  assert.equal(status, 200);
  assert.equal(body.sessions[0].session, 's1');
  assert.deepEqual(body.sessions[0].tools, []);
});

test('the ledger of a day with no log is a 404', async () => {
  assert.equal((await call('GET', '/api/ledger/2026-10-01')).status, 404);
});

test('without the secret nothing is read or written', async () => {
  for (const [method, path] of [['GET', '/'], ['GET', '/api/days'], ['GET', '/api/ping?nonce=x'], ['POST', '/api/report']]) {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
    assert.equal(res.status, 403, `${method} ${path}`);
  }
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/days`, { headers: { 'x-claudar-secret': 'wrong' } })).status, 403);
});

test('the journal is never started without a secret', async () => {
  const { startServer } = await import('../src/server.mjs');
  assert.throws(() => startServer({ port: 0, timeZone: 'UTC' }), /secret/);
});
