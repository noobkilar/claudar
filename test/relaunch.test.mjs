import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRelauncher, EXPIRY_MS, SETTLE_MS } from '../server/relaunch.mjs';
import { createSelfCloser } from '../server/selfclose.mjs';

const RULE = '─'.repeat(40);
const EMPTY = `${RULE}\n❯ \n${RULE}`;
const DRAFT = `${RULE}\n❯ un brouillon\n${RULE}`;
const DRAFT_EMPTY_FIRST_LINE = `${RULE}\n❯ \n  deuxieme ligne\n${RULE}`;

function setup({ reopen, read, isHeld, store = {} } = {}) {
  const row = { sessionId: 's1', pane: 'w1:p1', status: 'working' };
  const world = { clock: 1_000_000, screen: EMPTY, isHeld: false, rows: [row] };
  const reopened = [];
  const failed = [];
  const relauncher = createRelauncher({
    rowOf: (id) => world.rows.find((r) => r.sessionId === id) ?? null,
    read: async () => { read?.(world); return world.screen; },
    isHeld: isHeld ?? (() => world.isHeld),
    reopen: reopen ?? (async (r) => { reopened.push(r.sessionId); return { pane: 'w1:p2' }; }),
    onFailed: ({ sessionId }) => failed.push(sessionId),
    now: () => world.clock, store,
  });
  const pass = async (ms) => { world.clock += ms; await relauncher.tick(); };
  return { relauncher, row, world, reopened, failed, pass };
}

test('a session is reopened once, after its turn has ended and stayed ended', async () => {
  const { relauncher, row, reopened, pass } = setup();
  relauncher.arm('s1');
  await pass(SETTLE_MS * 2);
  assert.deepEqual(reopened, [], 'still working');
  row.status = 'idle';
  await pass(1);
  assert.deepEqual(reopened, [], 'just came to rest');
  row.status = 'working';
  await pass(SETTLE_MS);
  row.status = 'done';
  await pass(1);
  assert.deepEqual(reopened, [], 'the rest starts over after more work');
  await pass(SETTLE_MS);
  await pass(SETTLE_MS);
  assert.deepEqual(reopened, ['s1']);
});

test('a session never asked for is left alone', async () => {
  const { row, reopened, pass } = setup();
  row.status = 'idle';
  await pass(1);
  await pass(SETTLE_MS);
  assert.deepEqual(reopened, []);
});

test('a draft whose first line is empty makes it wait', async () => {
  const { relauncher, row, world, reopened, pass } = setup();
  row.status = 'idle';
  relauncher.arm('s1');
  world.screen = DRAFT_EMPTY_FIRST_LINE;
  await pass(1);
  await pass(SETTLE_MS);
  assert.deepEqual(reopened, []);
});

test('a draft in the prompt box or a held message makes it wait', async () => {
  const { relauncher, row, world, reopened, pass } = setup();
  row.status = 'idle';
  relauncher.arm('s1');
  world.screen = DRAFT;
  await pass(1);
  await pass(SETTLE_MS);
  assert.deepEqual(reopened, []);
  world.screen = EMPTY;
  world.isHeld = true;
  await pass(SETTLE_MS);
  assert.deepEqual(reopened, []);
  world.isHeld = false;
  await pass(1);
  await pass(SETTLE_MS);
  assert.deepEqual(reopened, ['s1']);
});

test('a sub-session with an armed self-close is relaunched only once that close settles', async () => {
  let isOwned = true;
  const closer = createSelfCloser({ rowOf: () => undefined, isOwned: () => isOwned, onSettled: () => {} });
  const { relauncher, row, reopened, pass } = setup({ isHeld: (id) => closer.isArmed(id) });
  row.status = 'idle';
  closer.arm('s1');
  relauncher.arm('s1');
  await pass(1);
  await pass(SETTLE_MS);
  assert.deepEqual(reopened, []);
  isOwned = false;
  await closer.tick();
  await pass(1);
  await pass(SETTLE_MS);
  assert.deepEqual(reopened, ['s1']);
});

test('an old request is dropped rather than closing a session long after', async () => {
  const { relauncher, row, reopened, pass } = setup();
  relauncher.arm('s1');
  await pass(EXPIRY_MS + 1);
  row.status = 'idle';
  await pass(1);
  await pass(SETTLE_MS);
  assert.deepEqual(reopened, []);
});

test('a request outlives a restart of Claudar, whose first rows are empty', async () => {
  const store = {};
  setup({ store }).relauncher.arm('s1');
  const after = setup({ store: JSON.parse(JSON.stringify(store)) });
  after.world.rows = [];
  await after.pass(1);
  after.row.status = 'idle';
  after.world.rows = [after.row];
  await after.pass(1);
  await after.pass(SETTLE_MS);
  assert.deepEqual(after.reopened, ['s1']);
});

test('a failed reopening is said once and not tried again', async () => {
  let tries = 0;
  const { relauncher, row, failed, pass } = setup({ reopen: async () => { tries += 1; throw new Error('no_tab'); } });
  row.status = 'idle';
  relauncher.arm('s1');
  await pass(1);
  await pass(SETTLE_MS);
  await pass(SETTLE_MS);
  assert.equal(tries, 1);
  assert.deepEqual(failed, ['s1']);
});

test('a session found at work when reopened keeps its request', async () => {
  const answers = [{ code: 'busy' }, { pane: 'w1:p2' }];
  let tries = 0;
  const { relauncher, row, failed, pass } = setup({ reopen: async () => answers[tries++] });
  row.status = 'idle';
  relauncher.arm('s1');
  await pass(1);
  await pass(SETTLE_MS);
  await pass(1);
  await pass(SETTLE_MS);
  await pass(SETTLE_MS);
  assert.equal(tries, 2);
  assert.deepEqual(failed, []);
});

test('background work holds the relaunch', async () => {
  const { relauncher, row, reopened, pass } = setup();
  Object.assign(row, { status: 'idle', waitingOn: [{ id: 't1', kind: 'shell' }] });
  relauncher.arm('s1');
  await pass(1);
  await pass(SETTLE_MS);
  assert.deepEqual(reopened, []);
  row.waitingOn = [];
  await pass(1);
  await pass(SETTLE_MS);
  assert.deepEqual(reopened, ['s1']);
});

test('a session that changes while its screen is read is not reopened', async () => {
  for (const change of [(w) => { w.rows = []; }, (w) => { w.rows[0].status = 'working'; }]) {
    const { relauncher, row, world, reopened, pass } = setup({ read: (w) => change(w) });
    row.status = 'idle';
    relauncher.arm('s1');
    await pass(1);
    await pass(SETTLE_MS);
    assert.deepEqual(reopened, []);
  }
});

test('a refusal that is not about work under way is said, not retried', async () => {
  let tries = 0;
  const { relauncher, row, failed, pass } = setup({ reopen: async () => { tries += 1; return { code: 'no_transcript' }; } });
  row.status = 'idle';
  relauncher.arm('s1');
  for (const ms of [1, SETTLE_MS, 1, SETTLE_MS]) await pass(ms);
  assert.equal(tries, 1);
  assert.deepEqual(failed, ['s1']);
});

test('work found just before the old tab closes keeps the request', async () => {
  let tries = 0;
  const { relauncher, row, failed, pass } = setup({ reopen: async () => { tries += 1; if (tries === 1) throw Object.assign(new Error('busy'), { code: 'busy' }); return { pane: 'w1:p2' }; } });
  row.status = 'idle';
  relauncher.arm('s1');
  for (const ms of [1, SETTLE_MS, 1, SETTLE_MS]) await pass(ms);
  assert.equal(tries, 2);
  assert.deepEqual(failed, []);
});

const CLI = fileURLToPath(new URL('../bin/claudar-relaunch', import.meta.url));
function home() {
  const dir = mkdtempSync(join(tmpdir(), 'relaunch-cli-'));
  mkdirSync(join(dir, 'claudar'));
  writeFileSync(join(dir, 'claudar', 'secret'), 'sekret');
  return dir;
}
const run = (env, args = []) => new Promise((resolve) => {
  execFile(process.execPath, [CLI, ...args], { env: { ...process.env, ...env } }, (err, stdout, stderr) => resolve({ code: err?.code ?? 0, stdout, stderr }));
});
async function listen(t, answer) {
  const asked = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    asked.push([req.method, req.url, req.headers['x-claudar-secret'], JSON.parse(raw)]);
    res.writeHead(answer.status, { 'content-type': 'application/json' }).end(JSON.stringify(answer.json));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { asked, port: String(server.address().port) };
}

test('the CLI asks for the session it runs in', async (t) => {
  const { asked, port } = await listen(t, { status: 202, json: { isArmed: true } });
  const answer = await run({ XDG_STATE_HOME: home(), CLAUDAR_PORT: port, CLAUDE_CODE_SESSION_ID: 'abc' });
  assert.equal(answer.code, 0, answer.stderr);
  assert.deepEqual(asked, [['POST', '/session/relaunch', 'sekret', { sessionId: 'abc' }]]);
});

test('the CLI exits 1 on a refusal or outside a session, 2 when Claudar is down', async (t) => {
  const { asked, port } = await listen(t, { status: 409, json: { code: 'not_live', message: 'not open' } });
  const env = { XDG_STATE_HOME: home(), CLAUDAR_PORT: port, CLAUDE_CODE_SESSION_ID: 'abc' };
  const refused = await run(env);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /not open/);
  assert.equal((await run({ ...env, CLAUDE_CODE_SESSION_ID: '' })).code, 1);
  assert.equal((await run(env, ['--help'])).code, 1);
  assert.equal(asked.length, 1);
  assert.equal((await run({ ...env, XDG_STATE_HOME: mkdtempSync(join(tmpdir(), 'no-claudar-')) })).code, 2);
});
