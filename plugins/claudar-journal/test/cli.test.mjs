import './tmp.mjs';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CLI = new URL('../bin/claudar-journal.mjs', import.meta.url).pathname;
const CHANGELOG = new URL('./fixtures/jira-changelog.json', import.meta.url).pathname;
let env;

const today = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const activityLine = (at, session = 's1') => JSON.stringify({ at, session, event: 'UserPromptSubmit', repo: 'api', branch: 'stories/ABC-1-x', ticket: 'ABC-1' });

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'dj-cli-'));
  env = { ...process.env, CLAUDAR_JOURNAL_DIR: join(root, 'journal'), CLAUDAR_JOURNAL_ACTIVITY_DIR: join(root, 'activity'), CLAUDE_PROJECTS_DIR: join(root, 'projects'), CLAUDAR_JOURNAL_EMAIL: 'dev@example.com', CLAUDAR_JOURNAL_SOURCES_DIR: join(root, 'sources'), CLAUDAR_JOURNAL_CONFIG: join(root, 'config.json'), CLAUDAR_STATE_DIR: join(root, 'state'), TZ: 'America/Toronto' };
  spawnSync('mkdir', ['-p', env.CLAUDAR_JOURNAL_ACTIVITY_DIR, env.CLAUDE_PROJECTS_DIR]);
});

const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { env, encoding: 'utf8' });

test('build with no activity for the day says why and exits 2', () => {
  const r = cli('build', '2026-10-22');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /plugin's activity hook/);
  assert.ok(r.stderr.includes(env.CLAUDAR_JOURNAL_ACTIVITY_DIR), r.stderr);
});

test('build last builds the latest day before today', () => {
  for (const day of ['2026-10-21', '2026-10-22', today]) {
    writeFileSync(join(env.CLAUDAR_JOURNAL_ACTIVITY_DIR, `${day}.jsonl`), [activityLine(`${day}T14:00:00Z`), activityLine(`${day}T14:05:00Z`)].join('\n'));
  }
  const r = cli('build', 'last');
  assert.equal(r.status, 0, r.stderr);
  const model = JSON.parse(r.stdout);
  assert.equal(model.day, '2026-10-22');
  assert.equal(model.lanes[0].blocks[0].ticket, 'ABC-1');
  assert.ok(JSON.parse(readFileSync(join(env.CLAUDAR_JOURNAL_DIR, '2026-10-22.json'), 'utf8')));
});

test('status stores the transitions of a connector response', () => {
  const r = cli('status', 'ABC-2', `@${CHANGELOG}`);
  assert.equal(r.status, 0, r.stderr);
  const statuses = JSON.parse(readFileSync(join(env.CLAUDAR_JOURNAL_DIR, 'statuses.json'), 'utf8'));
  assert.deepEqual(statuses['ABC-2'].transitions, [{ from: 'Nouveau', to: 'In Development', at: '2026-11-07T03:32:26.964Z' }]);
});

test('answer appends an answer', () => {
  assert.equal(cli('answer', '2026-10-22', 'hole:2026-10-22~12:00', 'label', 'dîner').status, 0);
  const [line] = readFileSync(join(env.CLAUDAR_JOURNAL_DIR, 'answers.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(line.value, 'dîner');
});

test('an unknown answer kind is refused', () => {
  assert.equal(cli('answer', '2026-10-22', 'hole:x', 'guess', 'y').status, 1);
});

test('open refuses a port held by something that is not claudar-journal', async () => {
  const squatter = createServer((_, res) => res.writeHead(404).end()).listen(0, '127.0.0.1');
  await new Promise((r) => squatter.once('listening', r));
  env.CLAUDAR_JOURNAL_PORT = String(squatter.address().port);
  const r = await new Promise((resolve) => {
    import('node:child_process').then(({ spawn }) => {
      const child = spawn(process.execPath, [CLI, 'open'], { env });
      let stderr = '';
      child.stderr.on('data', (d) => (stderr += d));
      child.on('close', (status) => resolve({ status, stderr }));
    });
  });
  squatter.close();
  assert.equal(r.status, 1);
  assert.match(r.stderr, new RegExp(env.CLAUDAR_JOURNAL_PORT));
  assert.match(r.stderr, /CLAUDAR_JOURNAL_PORT/);
});

test('a session crossing midnight keeps its last minutes before midnight', () => {
  // Toronto, EDT: 23:30, 23:40, 23:50 are in the 22nd's file, 00:05 and 00:15 in the 23rd's.
  writeFileSync(join(env.CLAUDAR_JOURNAL_ACTIVITY_DIR, '2026-10-22.jsonl'), ['03:30', '03:40', '03:50'].map((t) => activityLine(`2026-10-23T${t}:00Z`)).join('\n'));
  writeFileSync(join(env.CLAUDAR_JOURNAL_ACTIVITY_DIR, '2026-10-23.jsonl'), ['04:05', '04:15'].map((t) => activityLine(`2026-10-23T${t}:00Z`)).join('\n'));
  const day = JSON.parse(cli('build', '2026-10-22').stdout);
  assert.equal(day.lanes[0].blocks.at(-1).end, '2026-10-23T04:00:00Z');
  assert.equal(day.totals[0].activeMinutes, 30);
});

test("build last with no log at all names the plugin's activity hook", () => {
  const r = cli('build', 'last');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /plugin's activity hook/);
  assert.ok(r.stderr.includes(env.CLAUDAR_JOURNAL_ACTIVITY_DIR), r.stderr);
});

test('a TZ that Intl rejects falls back to the system zone', () => {
  writeFileSync(join(env.CLAUDAR_JOURNAL_ACTIVITY_DIR, '2026-10-22.jsonl'), [activityLine('2026-10-22T14:00:00Z'), activityLine('2026-10-22T14:05:00Z')].join('\n'));
  env.TZ = ':/etc/localtime';
  const r = cli('build', '2026-10-22');
  assert.equal(r.status, 0, r.stderr);
});

test('open gives up on a port that accepts and never answers', async () => {
  const sockets = [];
  const silent = (await import('node:net')).createServer((s) => sockets.push(s)).listen(0, '127.0.0.1');
  await new Promise((r) => silent.once('listening', r));
  env.CLAUDAR_JOURNAL_PORT = String(silent.address().port);
  const started = Date.now();
  const r = await new Promise((resolve) => {
    import('node:child_process').then(({ spawn }) => {
      const child = spawn(process.execPath, [CLI, 'open'], { env });
      let stderr = '';
      child.stderr.on('data', (d) => (stderr += d));
      child.on('close', (status) => resolve({ status, stderr }));
    });
  });
  sockets.forEach((s) => s.destroy());
  silent.close();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /CLAUDAR_JOURNAL_PORT/);
  assert.ok(Date.now() - started < 8000);
});

test('open starts the board and prints its localhost URL', async () => {
  const probe = createServer().listen(0, '127.0.0.1');
  await new Promise((r) => probe.once('listening', r));
  env.CLAUDAR_JOURNAL_PORT = String(probe.address().port);
  await new Promise((r) => probe.close(r));
  const r = cli('open');
  try {
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), `http://localhost:${env.CLAUDAR_JOURNAL_PORT}/`);
  } finally {
    const pid = spawnSync('sh', ['-c', `ss -ltnp | grep ':${env.CLAUDAR_JOURNAL_PORT} ' | grep -o 'pid=[0-9]*' | cut -d= -f2`], { encoding: 'utf8' }).stdout.trim();
    if (pid) process.kill(Number(pid));
  }
});

test('reports prints the board reports as JSON, newest first, and an empty list when there are none', () => {
  assert.deepEqual(JSON.parse(cli('reports').stdout), []);
  spawnSync('mkdir', ['-p', env.CLAUDAR_JOURNAL_DIR]);
  writeFileSync(join(env.CLAUDAR_JOURNAL_DIR, 'reports.jsonl'), [{ kind: 'bug', title: 'old', at: '2026-11-06T10:00:00Z' }, { kind: 'idea', title: 'new', ticket: 'ABC-2', at: '2026-11-07T10:00:00Z' }].map((r) => JSON.stringify(r)).join('\n'));
  const r = cli('reports');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((x) => x.title), ['new', 'old']);
});

test('now lists the sessions active in the last hour, without the one asking', () => {
  const at = (minutesAgo) => new Date(Date.now() - minutesAgo * 60000).toISOString();
  writeFileSync(join(env.CLAUDAR_JOURNAL_ACTIVITY_DIR, `${today}.jsonl`), [activityLine(at(5), 'other'), activityLine(at(2), 'me'), activityLine(at(200), 'gone')].join('\n'));
  const r = cli('now', '--self', 'me');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((s) => s.session), ['other']);
  assert.deepEqual(JSON.parse(cli('now', '300').stdout).map((s) => s.session), ['me', 'other', 'gone']);
});

// Any answer counts: a board refuses a caller without its secret.
const portIsServed = (port) => fetch(`http://127.0.0.1:${port}/api/days`, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);

test('autostart starts the board in the background and prints nothing', async () => {
  const port = String(20000 + Math.floor(Math.random() * 20000));
  const r = spawnSync(process.execPath, [CLI, 'autostart'], { env: { ...env, CLAUDAR_JOURNAL_PORT: port }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout + r.stderr, '');
  let up = false;
  for (let i = 0; i < 30 && !up; i++) {
    await new Promise((res) => setTimeout(res, 100));
    up = await portIsServed(port);
  }
  assert.ok(up);
  spawnSync('sh', ['-c', `kill $(ss -ltnp | grep ':${port} ' | grep -o 'pid=[0-9]*' | cut -d= -f2)`]);
});

test('autostart does nothing when CLAUDAR_JOURNAL_AUTOSTART is off', async () => {
  const port = String(20000 + Math.floor(Math.random() * 20000));
  const r = spawnSync(process.execPath, [CLI, 'autostart'], { env: { ...env, CLAUDAR_JOURNAL_PORT: port, CLAUDAR_JOURNAL_AUTOSTART: 'off' }, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout + r.stderr, '');
  await new Promise((res) => setTimeout(res, 500));
  assert.equal(await portIsServed(port), false);
});

test('autostart leaves the board stopped when Claudar is installed: the cockpit serves it', async () => {
  mkdirSync(env.CLAUDAR_STATE_DIR, { recursive: true });
  writeFileSync(join(env.CLAUDAR_STATE_DIR, 'state.json'), '{}');
  const port = String(20000 + Math.floor(Math.random() * 20000));
  const r = spawnSync(process.execPath, [CLI, 'autostart'], { env: { ...env, CLAUDAR_JOURNAL_PORT: port }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  await new Promise((res) => setTimeout(res, 500));
  assert.equal(await portIsServed(port), false);
});

test('the plugin runs autostart when a session starts, asynchronously', () => {
  const hooks = JSON.parse(readFileSync(new URL('../hooks/hooks.json', import.meta.url), 'utf8')).hooks.SessionStart;
  const hook = hooks.flatMap((h) => h.hooks).find((h) => /claudar-journal\.mjs" autostart/.test(h.command));
  assert.ok(hook);
  assert.equal(hook.async, true);
});

test('the plugin records activity on prompts, stops, commits and Jira writes, through a script that exists', () => {
  const { hooks } = JSON.parse(readFileSync(new URL('../hooks/hooks.json', import.meta.url), 'utf8'));
  const recorder = (event) => hooks[event].filter((h) => h.hooks.some((x) => /bin\/record\.mjs"$/.test(x.command)));
  assert.equal(recorder('UserPromptSubmit').length, 1);
  assert.equal(recorder('Stop').length, 1);
  assert.deepEqual(recorder('PostToolUse').map((h) => h.matcher.split('__')[0]), ['Bash', 'mcp']);
  assert.ok(existsSync(new URL('../bin/record.mjs', import.meta.url)));
});

test('calendar stores the day calendar, and build shows it as the agenda lane', () => {
  writeFileSync(join(env.CLAUDAR_JOURNAL_ACTIVITY_DIR, '2026-10-22.jsonl'), [activityLine('2026-10-22T14:00:00Z'), activityLine('2026-10-22T14:05:00Z')].join('\n'));
  const events = [{ summary: 'DSM', start: { dateTime: '2026-10-22T09:00:00-04:00' }, end: { dateTime: '2026-10-22T09:15:00-04:00' } }];
  const r = spawnSync(process.execPath, [CLI, 'calendar', '2026-10-22', '-'], { env, input: JSON.stringify({ events }), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const model = JSON.parse(cli('build', '2026-10-22').stdout);
  assert.deepEqual(model.sources.map((s) => [s.source, s.blocks.map((b) => b.title)]), [['agenda', ['DSM']]]);
});

test('find prints every day and session that worked on a ticket', () => {
  writeFileSync(join(env.CLAUDAR_JOURNAL_ACTIVITY_DIR, '2026-10-21.jsonl'), [activityLine('2026-10-21T14:00:00Z'), activityLine('2026-10-21T14:10:00Z')].join('\n'));
  writeFileSync(join(env.CLAUDAR_JOURNAL_ACTIVITY_DIR, '2026-10-22.jsonl'), [activityLine('2026-10-22T15:00:00Z', 's2'), activityLine('2026-10-22T15:10:00Z', 's2')].join('\n'));
  const r = cli('find', 'ABC-1');
  assert.equal(r.status, 0, r.stderr);
  const found = JSON.parse(r.stdout);
  assert.deepEqual(found.days.map((d) => [d.day, d.sessions.map((s) => s.session)]), [['2026-10-21', ['s1']], ['2026-10-22', ['s2']]]);
});
