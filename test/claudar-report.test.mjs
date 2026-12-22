import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../bin/claudar-report', import.meta.url));

function home() {
  const dir = mkdtempSync(join(tmpdir(), 'report-cli-'));
  mkdirSync(join(dir, 'claudar'));
  writeFileSync(join(dir, 'claudar', 'secret'), 'sekret\n');
  writeFileSync(join(dir, 'report.txt'), 'asked: x\ndone: y\n');
  return dir;
}

const run = (args, env) => new Promise((resolve) => {
  execFile(process.execPath, [CLI, ...args], { env: { ...process.env, ...env } }, (err, stdout, stderr) => resolve({ code: err?.code ?? 0, stdout, stderr }));
});

async function stub(t, answer) {
  const posts = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    posts.push({ route: `${req.method} ${req.url}`, secret: req.headers['x-claudar-secret'], origin: req.headers.origin, body: JSON.parse(raw) });
    const { status, json } = answer();
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { posts, port: server.address().port };
}

test('posts the file as this session\'s report', async (t) => {
  const dir = home();
  const { posts, port } = await stub(t, () => ({ status: 200, json: { isAccepted: true } }));
  const answer = await run([join(dir, 'report.txt')], { XDG_STATE_HOME: dir, CLAUDAR_PORT: String(port), CLAUDE_CODE_SESSION_ID: 'abc' });
  assert.equal(answer.code, 0, answer.stderr);
  assert.deepEqual(posts, [{ route: 'POST /session/report', secret: 'sekret', origin: `http://127.0.0.1:${port}`, body: { sessionId: 'abc', report: 'asked: x\ndone: y\n' } }]);
});

test('exit 1 with the message of a refusal', async (t) => {
  const dir = home();
  const { port } = await stub(t, () => ({ status: 400, json: { code: 'report', message: 'a report is 1 to 1500 characters' } }));
  const answer = await run([join(dir, 'report.txt')], { XDG_STATE_HOME: dir, CLAUDAR_PORT: String(port), CLAUDE_CODE_SESSION_ID: 'abc' });
  assert.equal(answer.code, 1);
  assert.match(answer.stderr, /a report is 1 to 1500 characters/);
});

test('exit 2 when nothing listens', async () => {
  const dir = home();
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  const answer = await run([join(dir, 'report.txt')], { XDG_STATE_HOME: dir, CLAUDAR_PORT: String(port), CLAUDE_CODE_SESSION_ID: 'abc' });
  assert.equal(answer.code, 2);
  assert.match(answer.stderr, /not running/);
});

test('nothing is posted outside a session, without a file or with an unreadable one', async (t) => {
  const dir = home();
  const { posts, port } = await stub(t, () => ({ status: 200, json: { isAccepted: true } }));
  const env = { XDG_STATE_HOME: dir, CLAUDAR_PORT: String(port), CLAUDE_CODE_SESSION_ID: 'abc' };
  assert.equal((await run([join(dir, 'report.txt')], { ...env, CLAUDE_CODE_SESSION_ID: '' })).code, 1);
  assert.equal((await run([], env)).code, 1);
  assert.equal((await run([join(dir, 'absent')], env)).code, 1);
  assert.deepEqual(posts, []);
});

test('only a regular file under the temp folder is read, symlinks resolved', async (t) => {
  const dir = home();
  const { posts, port } = await stub(t, () => ({ status: 200, json: { isAccepted: true } }));
  const env = { XDG_STATE_HOME: dir, CLAUDAR_PORT: String(port), CLAUDE_CODE_SESSION_ID: 'abc' };
  const outside = fileURLToPath(new URL('../package.json', import.meta.url));
  symlinkSync(outside, join(dir, 'link'));
  for (const file of [outside, join(dir, 'link'), dir]) {
    const answer = await run([file], env);
    assert.equal(answer.code, 1, file);
    assert.match(answer.stderr, /scratchpad/);
  }
  assert.deepEqual(posts, []);
});
