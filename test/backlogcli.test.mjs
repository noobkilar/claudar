import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBacklog } from '../server/backlog.mjs';
import { backlogRoutes } from '../server/backlogroutes.mjs';

const CLI = fileURLToPath(new URL('../bin/claudar-backlog', import.meta.url));

function home() {
  const dir = mkdtempSync(join(tmpdir(), 'backlog-cli-'));
  mkdirSync(join(dir, 'claudar'));
  writeFileSync(join(dir, 'claudar', 'secret'), 'sekret');
  return dir;
}

const run = (args, env) => new Promise((resolve) => {
  execFile(process.execPath, [CLI, ...args], { env: { ...process.env, ...env } }, (err, stdout, stderr) => resolve({ code: err?.code ?? 0, stdout, stderr }));
});

test('add, list, link and done through a server', async (t) => {
  const dir = home();
  const routes = backlogRoutes({ backlog: createBacklog({ dir }), broadcast: () => {} });
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    assert.equal(req.headers['x-claudar-secret'], 'sekret');
    const { status = 200, json } = await routes[`${req.method} ${req.url}`]({ body: raw ? JSON.parse(raw) : {} });
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const env = { XDG_STATE_HOME: dir, CLAUDAR_PORT: String(server.address().port), CLAUDE_CODE_SESSION_ID: 'abc' };

  const added = await run(['add', 'Fix the hub', '--repo', 'claudar'], env);
  const [, id] = /^added ([0-9a-f]{6}) /.exec(added.stdout);
  assert.equal(createBacklog({ dir }).get(id).sessionId, 'abc');
  assert.match((await run(['link', id, 'https://x.test/issues/1'], env)).stdout, /issues\/1/);
  assert.match((await run(['list'], env)).stdout, /Fix the hub/);
  assert.equal((await run(['done', id], env)).code, 0);
  assert.equal((await run(['list'], env)).stdout, 'no task\n');
  assert.match((await run(['list', '--all'], env)).stdout, /done {2}claudar/);
  assert.equal((await run(['done', 'ffffff'], env)).code, 1);
  assert.equal((await run(['add'], env)).code, 1);
  assert.equal((await run(['add', 'x', '--notes', 'y'], env)).code, 1);
  assert.equal((await run(['add', '--help'], env)).code, 1);
});

test('exit 2 when nothing listens', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  const answer = await run(['add', 'lost'], { XDG_STATE_HOME: home(), CLAUDAR_PORT: String(port) });
  assert.equal(answer.code, 2);
  assert.match(answer.stderr, /nothing was saved/);
});
