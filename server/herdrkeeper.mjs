import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { defaultSocketPath, mainSocketPath } from './herdr.mjs';

const COOLDOWN_MS = 30_000;
const UNIT = 'claudar-herdr';

// herdr takes its socket from HERDR_SOCKET_PATH but restores the main sessions whatever it says; only
// a named session (HERDR_SESSION, --session) has a layout of its own.
export function isMainServer({ argv, env }, { home = homedir(), mainSocket = mainSocketPath() } = {}) {
  if (basename(argv[0] ?? '') !== 'herdr' || argv.length !== 2 || argv[1] !== 'server') return false;
  return env.HOME === home && !env.HERDR_SESSION && (!env.HERDR_SOCKET_PATH || env.HERDR_SOCKET_PATH === mainSocket);
}

// The pid of the main herdr server. Null without /proc: herdr's own check on its sockets is then the only one.
function runningMainServer() {
  let pids;
  try { pids = readdirSync('/proc').filter((name) => /^\d+$/.test(name)); } catch { return null; }
  const partsOf = (pid, file) => readFileSync(`/proc/${pid}/${file}`, 'utf8').split('\0').filter(Boolean);
  for (const pid of pids) {
    try {
      const argv = partsOf(pid, 'cmdline');
      if (basename(argv[0] ?? '') !== 'herdr') continue;
      const env = Object.fromEntries(partsOf(pid, 'environ').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
      if (isMainServer({ argv, env })) return Number(pid);
    } catch {}
  }
  return null;
}

// Starts `herdr server` when its socket cannot be reached, at most once per cooldown. Under systemd
// it runs as its own transient unit: a child of Claudar would die with it, sessions included, at
// every restart. A second server would resume every session a second time, so none is started on
// another socket than the main one, nor while a main server is alive (herdr only checks its socket files).
export function createHerdrKeeper({ run = spawn, now = Date.now, cooldownMs = COOLDOWN_MS, isSystemd = () => process.platform === 'linux' && existsSync('/run/systemd/system'), socketPath = defaultSocketPath(), mainSocket = mainSocketPath(), runningServer = runningMainServer, warn = console.warn } = {}) {
  let lastAt = -Infinity;
  return {
    ensure() {
      if (socketPath !== mainSocket) return false;
      if (now() - lastAt < cooldownMs) return false;
      lastAt = now();
      const pid = runningServer();
      if (pid) {
        warn(`claudar: herdr (pid ${pid}) is running but does not answer on ${socketPath}; no second one is started`);
        return false;
      }
      const [cmd, args] = isSystemd()
        ? ['systemd-run', ['--user', '--collect', '--quiet', `--unit=${UNIT}`, '--setenv=PATH', 'herdr', 'server']]
        : ['herdr', ['server']];
      try {
        const child = run(cmd, args, { detached: true, stdio: 'ignore' });
        child.on?.('error', () => {});
        child.unref?.();
        return true;
      } catch {
        return false;
      }
    },
  };
}
