import { existsSync, readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join } from 'node:path';

// The Claude layer's update: what is installed (the setup's own record), what main holds (the same
// engine the layer's own update check reads), and one setup run per workstation, started from Claudar.
const ENGINE_CACHE_MS = 10 * 60_000;
const LOG_LINES = 400;

// A build ahead of main, or level with it, is not due: only a higher seq on main is.
export function behindCountOf(installed, latest) {
  if (!Number.isFinite(installed?.seq) || !Number.isFinite(latest?.seq)) return 0;
  return Math.max(0, latest.seq - installed.seq);
}

export const readInstallRecord = (home) => () => {
  const path = join(home, '.claude', 'install-state.json');
  if (!existsSync(path)) return null;
  try { return JSON.parse(readFileSync(path, 'utf8'))?.build ?? null; } catch { return null; }
};

export const runClaudeBuild = () => new Promise((resolve) => {
  execFile('claude-build', ['global', '--json'], { timeout: 60_000 }, (err, stdout) => {
    if (err) return resolve(null);
    try { resolve(JSON.parse(stdout)); } catch { resolve(null); }
  });
});

export function readUpdateStatus({ readInstalled, runEngine, now = Date.now }) {
  let cached = null;
  return {
    async read({ force = false } = {}) {
      if (force || !cached || now() - cached.at >= ENGINE_CACHE_MS) cached = { at: now(), value: await runEngine().catch(() => null) };
      const record = readInstalled();
      const installed = record ? { build: record.global ?? null, seq: record.seq ?? null } : null;
      const latest = cached.value ? { build: cached.value.build ?? null, seq: cached.value.seq ?? null } : null;
      return { installed, latest, behindCount: behindCountOf(installed, latest) };
    },
  };
}

export const createUpdater = ({ composeDir, ...rest }) => createRun({ ...rest, command: ['bash', 'scripts/setup.sh', '--yes'], cwd: composeDir });

// One command at a time, its log kept, its sudo asked in the page through `askpass`. No shell.
export function createRun({ spawn, command, cwd, askpass, env = process.env, onChange = () => {} }) {
  const [file, ...args] = command;
  let lines = [];
  let total = 0;
  let run = { state: 'idle', startedAt: null, endedAt: null, exitCode: null, lastError: null };
  const push = (line) => {
    lines.push(line);
    total += 1;
    if (lines.length > LOG_LINES) lines = lines.slice(-LOG_LINES);
  };
  const reader = (stream, isError) => {
    let rest = '';
    stream?.setEncoding?.('utf8');
    stream?.on('data', (chunk) => {
      const parts = (rest + chunk).split('\n');
      rest = parts.pop();
      for (const line of parts) {
        push(line);
        if (isError && line.trim()) run.lastError = line.trim();
      }
    });
    stream?.on('end', () => { if (rest) { push(rest); if (isError && rest.trim()) run.lastError = rest.trim(); } rest = ''; });
  };
  return {
    state: () => ({ ...run, lineCount: total }),
    start() {
      if (run.state === 'running') return { ...run };
      lines = [];
      total = 0;
      run = { state: 'running', startedAt: new Date().toISOString(), endedAt: null, exitCode: null, lastError: null };
      let child;
      try {
        child = spawn(file, args, { cwd, env: { ...env, SUDO_ASKPASS: askpass }, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (err) {
        run = { ...run, state: 'failed', endedAt: new Date().toISOString(), lastError: String(err?.message ?? err) };
        onChange();
        return { ...run };
      }
      reader(child.stdout, false);
      reader(child.stderr, true);
      child.on('error', (err) => { run = { ...run, state: 'failed', endedAt: new Date().toISOString(), lastError: String(err?.message ?? err) }; onChange(); });
      child.on('close', (code) => {
        if (run.state !== 'running') return;
        run = { ...run, state: code === 0 ? 'succeeded' : 'failed', endedAt: new Date().toISOString(), exitCode: code };
        onChange();
      });
      onChange();
      return { ...run };
    },
    log(after = 0) {
      const first = total - lines.length;
      const from = Math.max(Number(after) || 0, first);
      return { lines: lines.slice(from - first), next: total };
    },
  };
}
