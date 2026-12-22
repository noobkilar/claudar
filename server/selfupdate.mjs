import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

// Claudar's own update: how far this checkout is behind origin/main, and one run of scripts/update.sh.
// The run is its own systemd unit (the script restarts Claudar, which would kill a child) and its log
// ends with `exit=<code>`, so a page that reconnects after the restart still learns how it ended.
const FETCH_CACHE_MS = 10 * 60_000;
const STALE_RUN_MS = 15 * 60_000;
const LOG_LINES = 400;
const UNIT = 'claudar-update';
const run = promisify(execFile);

const REASONS = {
  'not-main': 'Ce dossier n’est pas sur la branche main.',
  'local-changes': 'Ce dossier a des changements non commités.',
  diverged: 'Ce dossier a des commits que origin/main n’a pas.',
};

export function reasonOf({ branch, isDirty, aheadCount }) {
  if (branch !== 'main') return 'not-main';
  if (isDirty) return 'local-changes';
  if (aheadCount > 0) return 'diverged';
  return null;
}

// `exit=0` closes a finished run; no closing line and a log not touched for a while is a run that died.
export function runOfLog(text, { modifiedAt, now }) {
  if (text == null) return { state: 'idle', exitCode: null };
  const exit = /^exit=(\d+)$/m.exec(text);
  if (exit) return { state: exit[1] === '0' ? 'succeeded' : 'failed', exitCode: Number(exit[1]) };
  return now - modifiedAt > STALE_RUN_MS ? { state: 'failed', exitCode: null } : { state: 'running', exitCode: null };
}

export function createSelfUpdate({ dir, stateDir, git = (args) => run('git', args, { cwd: dir, timeout: 60_000 }).then((r) => r.stdout.trim()), launch = spawn, now = Date.now, isSystemd = () => process.platform === 'linux' && existsSync('/run/systemd/system') }) {
  const logFile = join(stateDir, 'update.log');
  let cached = null;
  const commitOf = async (ref) => {
    const [sha, at, subject] = (await git(['log', '-1', '--format=%H%x09%cI%x09%s', ref])).split('\t');
    return { sha, short: sha.slice(0, 7), at, subject };
  };
  const count = async (range) => Number(await git(['rev-list', '--count', range]));
  const readLog = () => {
    if (!existsSync(logFile)) return { text: null, modifiedAt: 0 };
    return { text: readFileSync(logFile, 'utf8'), modifiedAt: statSync(logFile).mtimeMs };
  };
  const runState = () => {
    const { text, modifiedAt } = readLog();
    return { ...runOfLog(text, { modifiedAt, now: now() }), lineCount: text ? text.split('\n').length : 0 };
  };
  async function compare() {
    try {
      await git(['fetch', '--quiet', 'origin', 'main']);
      const [installed, latest, behindCount, aheadCount, branch, status] = await Promise.all([
        commitOf('HEAD'), commitOf('origin/main'), count('HEAD..origin/main'), count('origin/main..HEAD'),
        git(['rev-parse', '--abbrev-ref', 'HEAD']), git(['status', '--porcelain', '--untracked-files=no']),
      ]);
      const reason = reasonOf({ branch, isDirty: Boolean(status), aheadCount });
      return { installed, latest, behindCount, aheadCount, branch, reason, canUpdate: !reason };
    } catch (err) {
      return { error: String(err.stderr || err.message).split('\n')[0].slice(0, 200) };
    }
  }
  return {
    async read({ force = false } = {}) {
      if (force || !cached || now() - cached.at >= FETCH_CACHE_MS) cached = { at: now(), value: await compare() };
      return { ...cached.value, reasonText: REASONS[cached.value.reason] ?? null, run: runState() };
    },
    state: runState,
    start() {
      if (runState().state === 'running') return runState();
      mkdirSync(stateDir, { recursive: true });
      writeFileSync(logFile, '');
      const script = `bash scripts/update.sh >>${JSON.stringify(logFile)} 2>&1; echo "exit=$?" >>${JSON.stringify(logFile)}`;
      const [cmd, args] = isSystemd()
        ? ['systemd-run', ['--user', '--collect', '--quiet', `--unit=${UNIT}`, '--setenv=PATH', `--working-directory=${dir}`, 'bash', '-c', script]]
        : ['bash', ['-c', script]];
      try {
        const child = launch(cmd, args, { cwd: dir, detached: true, stdio: 'ignore' });
        child.on?.('error', () => writeFileSync(logFile, 'exit=127\n'));
        child.unref?.();
      } catch {
        writeFileSync(logFile, 'exit=127\n');
      }
      cached = null;
      return runState();
    },
    log(after = 0) {
      const lines = (readLog().text ?? '').split('\n').filter((l) => l && !/^exit=\d+$/.test(l)).slice(-LOG_LINES);
      return { lines: lines.slice(Math.min(Number(after) || 0, lines.length)), next: lines.length };
    },
  };
}
