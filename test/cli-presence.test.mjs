import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAccess } from '../server/access.mjs';
import { createServer } from '../server/http.mjs';

const SECRET = 's3cret';
const bin = (name) => fileURLToPath(new URL(`../bin/${name}`, import.meta.url));

// The page asks a browser for the access code: GET / answers 401 to a CLI.
async function claudarWithAccessCode(routes) {
  const home = mkdtempSync(join(tmpdir(), 'claudar-presence-'));
  const stateDir = join(home, 'claudar');
  mkdirSync(stateDir);
  writeFileSync(join(stateDir, 'secret'), SECRET);
  const server = createServer({
    hub: new EventEmitter(), herdr: {}, state: { secret: SECRET }, saveState: () => {}, pageHtml: () => '', port: 0,
    routes, access: createAccess({ stateDir, secret: SECRET }),
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  server.claudarPort = server.address().port;
  // No display: a CLI that misses the server must not open a real zenity dialog.
  const env = { ...process.env, HOME: home, XDG_STATE_HOME: home, CLAUDAR_PORT: String(server.claudarPort), DISPLAY: '', WAYLAND_DISPLAY: '' };
  const run = (name, args = []) => new Promise((resolve) => {
    execFile(bin(name), args, { env }, (err, stdout, stderr) => resolve({ code: err?.code ?? 0, stdout, stderr }));
  });
  const close = () => new Promise((r) => { server.closeAllConnections(); server.close(r); });
  return { home, run, close };
}

test('claudar-secret reaches a Claudar that asks for an access code', async () => {
  const c = await claudarWithAccessCode({ 'POST /secrets/ask': async () => ({ json: { status: 'written' } }) });
  try {
    const r = await c.run('claudar-secret', ['ask', 'a token', join(c.home, 'token.env')]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stderr, /written to/);
  } finally { await c.close(); }
});

test('claudar-askpass reaches a Claudar that asks for an access code', async () => {
  const c = await claudarWithAccessCode({ 'POST /secrets/ask': async () => ({ json: { status: 'ok', value: 'hunter2' } }) });
  try {
    const r = await c.run('claudar-askpass', ['password:']);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, 'hunter2\n');
  } finally { await c.close(); }
});
