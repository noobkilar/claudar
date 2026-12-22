import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { taskOfOutputPath } from './testruns.mjs';
import { profile } from './profile.mjs';

const run = promisify(execFile);

// The test runs on the workstation, from the process table: a vitest or playwright main process, not
// its workers or browsers.
export function parseTestProcesses(text) {
  const out = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const [, pid, elapsed, args] = m;
    if (/\bgrep\b/.test(args) || /\/(workers|chromium|playwright-core|server)\//.test(args)) continue;
    const vitest = /(?:^|[\s/])vitest(?:\.mjs)?\s*(.*)$/.exec(args);
    const playwright = /(?:^|[\s/])playwright(?:\.js)?\s+test\b\s*(.*)$/.exec(args);
    if (playwright) out.push({ pid: Number(pid), kind: 'playwright', elapsedS: Number(elapsed), args: playwright[1].trim() });
    else if (vitest) out.push({ pid: Number(pid), kind: 'vitest', elapsedS: Number(elapsed), args: vitest[1].trim() });
  }
  return out;
}

const readJson = (path) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };
const cwdOf = (pid) => { try { return readlinkSync(`/proc/${pid}/cwd`); } catch { return null; } };
const parentOf = (pid) => { try { return Number(readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\) /s, '').split(' ')[1]); } catch { return 0; } };
const fdOf = (pid, fd) => { try { return readlinkSync(`/proc/${pid}/fd/${fd}`); } catch { return null; } };

// Which Claude session started a run, and where its output is going: the shell Claude Code runs a
// command in writes to <tmp>/<project>/<session>/tasks/<task>.output, even when the command pipes.
export function liveTaskOf(pid, { parent = parentOf, fd = fdOf } = {}) {
  for (let p = pid, hops = 0; p > 1 && hops < 12; p = parent(p), hops++) {
    const task = taskOfOutputPath(fd(p, 1)) ?? taskOfOutputPath(fd(p, 2));
    if (task) return { ...task, file: fd(p, 1) && taskOfOutputPath(fd(p, 1)) ? fd(p, 1) : fd(p, 2) };
  }
  return null;
}

// Every command Claude Code is running right now, any runner: the processes whose output goes to a
// session's task file. Null where processes cannot be listed (no /proc, as on macOS).
export function liveTasks({ pids = () => readdirSync('/proc').filter((d) => /^\d+$/.test(d)).map(Number), fd = fdOf } = {}) {
  const found = new Map();
  let all;
  try { all = pids(); } catch { return null; }
  for (const pid of all) {
    const file = fd(pid, 1);
    const task = taskOfOutputPath(file);
    if (task && !found.has(task.task)) found.set(task.task, { ...task, pid, file });
  }
  return [...found.values()];
}

// The test processes on the workstation, each mapped to the session task whose output it writes.
export function createTests({ exec = run, lockDir = profile().e2eLockDir ? join(tmpdir(), profile().e2eLockDir) : null } = {}) {
  async function running() {
    let text = '';
    try { text = (await exec('ps', ['-eo', 'pid=,etimes=,args='], { maxBuffer: 8 << 20 })).stdout; } catch { /* no ps */ }
    const runs = parseTestProcesses(text).map((p) => { const live = liveTaskOf(p.pid); return { ...p, cwd: cwdOf(p.pid), sessionId: live?.sessionId ?? null, task: live?.task ?? null, outputFile: live?.file ?? null }; });
    const locks = existsSync(lockDir) ? readdirSync(lockDir).filter((f) => f.endsWith('.json')).map((f) => readJson(join(lockDir, f))).filter(Boolean) : [];
    for (const r of runs) if (r.kind === 'playwright') r.lock = locks.find((l) => Number(l.pid) === r.pid) ?? null;
    return runs;
  }
  return { running };
}
