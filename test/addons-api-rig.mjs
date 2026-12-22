import './tmp.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer as netServer } from 'node:net';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

export const REPO = fileURLToPath(new URL('..', import.meta.url));
export const SID = '11111111-2222-3333-4444-555555555555';
export const CATALOG = 'https://catalog.test/cat.git';
export const DEFAULT = 'https://github.com/noobkilar/claudar-addons.git';

export const write = (root, files) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), typeof text === 'string' ? text : JSON.stringify(text));
  }
};
export const commit = (dir) => {
  const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' });
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'x', '--allow-empty');
};

export async function boot() {
  const root = mkdtempSync(join(tmpdir(), 'api-'));
  const home = join(root, 'home'), fake = join(root, 'bin'), addons = join(root, 'addons'), repos = join(root, 'repos');
  for (const d of [home, fake, addons, repos, join(root, 'projects')]) mkdirSync(d, { recursive: true });
  const herdr = { status: 'idle', draft: '', calls: [] };
  write(home, { [`.claude/projects/p/${SID}.jsonl`]: [
    { type: 'user', message: { role: 'user', content: 'first' }, sessionId: SID, cwd: root, timestamp: '2026-12-14T10:00:00Z' },
    { type: 'user', message: { role: 'user', content: 'second' }, sessionId: SID, cwd: root, timestamp: '2026-12-14T10:01:00Z' },
    { type: 'user', isMeta: true, message: { role: 'user', content: 'meta' }, sessionId: SID, timestamp: '2026-12-14T10:02:00Z' },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n' });
  const sock = join(root, 'h.sock');
  const herdrServer = netServer((c) => c.on('data', (chunk) => {
    for (const line of String(chunk).split('\n').filter(Boolean)) {
      const { id, method, params } = JSON.parse(line);
      if (method !== 'session.snapshot') herdr.calls.push({ method, params });
      const result = method === 'session.snapshot'
        ? { snapshot: { agents: [{ agent: 'claude', agent_session: { value: SID }, pane_id: 'w1:p1', tab_id: 't1', workspace_id: 'w1', agent_status: herdr.status, cwd: root }], panes: [{ pane_id: 'w1:p1', tab_id: 't1' }], tabs: [], workspaces: [] } }
        : method === 'agent.read' ? { read: { text: `${'─'.repeat(40)}\n❯ ${herdr.draft}\n${'─'.repeat(40)}\n` } } : {};
      c.end(`${JSON.stringify({ id, result })}\n`);
    }
  }));
  await new Promise((r) => herdrServer.listen(sock, r));
  // git: addresses under test are read from local folders, nothing reaches the network.
  const map = { [CATALOG]: join(repos, 'catalog'), [DEFAULT]: join(repos, 'default') };
  write(repos, { 'default/marketplace.json': { name: 'fake default', addons: [] } });
  commit(join(repos, 'default'));
  const realGit = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  writeFileSync(join(fake, 'git'), `#!${process.execPath}
const {spawnSync}=require('child_process');const map=${JSON.stringify(map)};const a=process.argv.slice(2);const env={...process.env};
if(a[0]==='clone'){const i=a.indexOf('--');const u=a[i+1];if(!map[u]){console.error('fatal: offline '+u);process.exit(128)}a[i+1]='file://'+map[u];delete env.GIT_ALLOW_PROTOCOL}
process.exit(spawnSync(${JSON.stringify(realGit)},a,{env,stdio:'inherit'}).status??1)`);
  writeFileSync(join(fake, 'systemctl'), `#!/bin/sh\necho "$@" >> ${join(root, 'systemctl.log')}\n`);
  for (const f of ['git', 'systemctl']) chmodSync(join(fake, f), 0o755);
  symlinkSync(process.execPath, join(fake, 'node'));

  const port = await new Promise((r) => { const s = netServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
  const env = { HOME: home, PATH: `${fake}:/usr/bin:/bin`, HERDR_SOCKET_PATH: sock, CLAUDAR_PORT: String(port), CLAUDAR_ADDONS_DIR: addons, CLAUDAR_PROJECTS_HOME: join(root, 'projects') };
  const rig = { root, home, addons, repos, port, env, herdr, log: '', origin: `http://127.0.0.1:${port}` };

  rig.req = (method, path, { body, raw, headers = {}, auth = true } = {}) => new Promise((resolve, reject) => {
    const payload = raw ?? (body === undefined ? null : JSON.stringify(body));
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: { ...(auth && { 'x-claudar-secret': rig.secret }), ...(method !== 'GET' && { origin: rig.origin }), ...(payload && { 'content-length': Buffer.byteLength(payload) }), ...headers } }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    req.on('error', reject);
    req.end(payload ?? undefined);
  });
  rig.page = (path, body) => rig.req('POST', path, { body, headers: { 'sec-fetch-mode': 'cors' } });
  rig.switch = (id, isOn) => rig.req('POST', '/addons/switch', { body: { id, isOn } });
  rig.card = async (id) => (await rig.req('GET', '/addons/catalog')).json.addons.find((a) => a.id === id);
  rig.events = () => {
    const seen = [];
    const req = http.get(`${rig.origin}/events?secret=${rig.secret}`, (res) => { let buf = ''; res.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const f = buf.slice(0, i); buf = buf.slice(i + 2); const m = /^event: (.*)\ndata: (.*)$/s.exec(f); if (m) seen.push({ event: m[1], data: JSON.parse(m[2]) }); } }); });
    req.on('error', () => {});
    return { seen, close: () => req.destroy() };
  };
  rig.start = async () => {
    rig.child = spawn(process.execPath, [join(REPO, 'server/main.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    rig.child.stdout.on('data', (d) => { rig.log += d; });
    rig.child.stderr.on('data', (d) => { rig.log += d; });
    for (let i = 0; i < 100; i += 1) {
      await sleep(100);
      try {
        rig.secret = readFileSync(join(home, '.local/state/claudar/secret'), 'utf8').trim();
        const s = await rig.req('GET', '/state');
        if (s.json?.rows?.attended?.length + s.json?.rows?.unattended?.length) return;
      } catch {}
    }
    throw new Error(`no start\n${rig.log}`);
  };
  rig.stop = async () => { if (rig.child.exitCode === null) { rig.child.kill(); await new Promise((r) => rig.child.once('exit', r)); } };
  rig.close = async () => { await rig.stop(); herdrServer.close(); rmSync(root, { recursive: true, force: true }); };
  return rig;
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (isDone, timeoutMs = 10_000) => {
  const end = Date.now() + timeoutMs;
  while (!await isDone()) {
    if (Date.now() > end) throw new Error('timed out');
    await sleep(100);
  }
};
