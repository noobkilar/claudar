import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BadRequest } from './http.mjs';
import { subagentDigests } from './subagents.mjs';
import { bashLinesOf } from './bashlines.mjs';
import { liveTasks } from './tests.mjs';
import { testRunsOf, testSummaryOf, vitestRecapOf, hasFailureLines } from './testruns.mjs';
import { scriptRunsOf, assignTasks, commandOfShell, recentlyEnded } from './scriptruns.mjs';
import { e2eRecapOf } from '../web/testparse.js';

// What one session is running and wrote: tests, scripts, agents, tasks.
export function sessionViewRoutes({ allRows, hub, projectsHome, tests }) {
  // The live output Claude Code writes for a session's command: <tmp>/<project>/<session>/tasks/<task>.output.
  const TASK_ROOT = `/tmp/claude-${process.getuid?.() ?? 1000}`;
  const procText = (pid, name) => { try { return readFileSync(`/proc/${pid}/${name}`, 'utf8').replace(/\0/g, ' '); } catch { return ''; } };
  const procBornAt = (pid) => { try { return statSync(`/proc/${pid}`).ctimeMs; } catch { return 0; } };
  const taskOutput = (sessionId, task, from = 0) => {
    if (!/^[0-9a-f-]{36}$/.test(String(sessionId)) || !/^[a-z0-9]{4,40}$/.test(String(task))) return null;
    const file = (existsSync(TASK_ROOT) ? readdirSync(TASK_ROOT) : []).map((d) => join(TASK_ROOT, d, sessionId, 'tasks', `${task}.output`)).find((f) => existsSync(f));
    if (!file) return null;
    const buf = readFileSync(file);
    const start = Math.max(0, Math.min(Number.isFinite(from) ? from : 0, buf.length), buf.length - 400_000);
    return { text: buf.subarray(start).toString('utf8'), from: start, size: buf.length };
  };
  return {
    // The right-click menu's « Fermer »: closes the session's herdr tab; it stays in Reprendre.
    // The Tests addon, for one session: what it is running now, the test commands it ran, and the
    // coverage of the checkout it works in.
    'GET /tests': async ({ url }) => {
      const session = hub.session(url.searchParams.get('sessionId') ?? '');
      if (!session?.path) return { status: 404, json: { code: 'unknown_session' } };
      const live = (await tests.running()).filter((r) => r.sessionId === session.sessionId);
      const tasks = (liveTasks() ?? []).filter((t) => t.sessionId === session.sessionId);
      const runs = testRunsOf(bashLinesOf(session.path));
      const isWorking = !['idle', 'done'].includes(allRows().find((r) => r.sessionId === session.sessionId)?.status ?? 'idle');
      const claimed = new Set();
      for (const run of runs.filter((r) => r.state === 'running')) {
        // A background run names its task; a foreground one takes the task its session is writing.
        const task = run.task ? tasks.find((t) => t.task === run.task) : tasks.find((t) => !claimed.has(t.task));
        if (task) {
          claimed.add(task.task);
          Object.assign(run, { task: task.task, kind: live.find((p) => p.task === task.task)?.kind ?? null });
          continue;
        }
        if (!run.task) { if (!isWorking) run.state = 'ended'; continue; }
        // A background run whose process is gone: its output file says how it ended.
        const text = taskOutput(session.sessionId, run.task)?.text ?? '';
        run.summary = testSummaryOf(text);
        run.recap = vitestRecapOf(text);
        run.e2e = e2eRecapOf(text);
        run.output = text.slice(-20_000);
        run.state = run.summary ? (run.summary.failed ? 'failed' : 'passed') : hasFailureLines(text) ? 'failed' : 'ended';
      }
      const orphans = live.filter((p) => !claimed.has(p.task));
      const cwd = session.cwd;
      return { json: { cwd, runs, orphans } };
    },
    // The Scripts console: the session's running commands with their live task, its history, and
    // one script whole.
    'GET /scripts': async ({ url }) => {
      const session = hub.session(url.searchParams.get('sessionId') ?? '');
      if (!session?.path) return { status: 404, json: { code: 'unknown_session' } };
      const tasks = (liveTasks() ?? []).filter((t) => t.sessionId === session.sessionId).map((t) => ({ ...t, command: commandOfShell(procText(t.pid, 'cmdline')), bornAt: procBornAt(t.pid) }));
      const all = scriptRunsOf(bashLinesOf(session.path));
      const runs = assignTasks(all.filter((r) => r.state === 'running'), tasks);
      return { json: { runs: runs.filter((r) => r.isLive).map(({ output, ...r }) => r), recent: recentlyEnded(all).reverse().map(({ output, ...r }) => r) } };
    },
    'GET /subagents': async ({ url }) => {
      const session = hub.session(url.searchParams.get('sessionId') ?? '');
      if (!session?.path) return { status: 404, json: { code: 'unknown_session' } };
      return { json: { agents: subagentDigests(session.path) } };
    },
    'GET /scripts/history': async ({ url }) => {
      const session = hub.session(url.searchParams.get('sessionId') ?? '');
      if (!session?.path) return { status: 404, json: { code: 'unknown_session' } };
      return { json: { runs: scriptRunsOf(bashLinesOf(session.path)).map(({ output, ...r }) => ({ ...r, command: r.command.slice(0, 400), outputChars: output?.length ?? null })) } };
    },
    'GET /scripts/one': async ({ url }) => {
      const session = hub.session(url.searchParams.get('sessionId') ?? '');
      const run = session?.path ? scriptRunsOf(bashLinesOf(session.path)).find((r) => r.id === url.searchParams.get('id')) : null;
      if (!run) return { status: 404, json: { code: 'not_found' } };
      const file = run.task ? taskOutput(session.sessionId, run.task)?.text : null;
      return { json: { ...run, output: (file ?? run.output ?? '').slice(-400_000) } };
    },
    'GET /session/transcript': async ({ url }) => {
      const past = hub.transcriptOf(url.searchParams.get('sessionId') ?? '');
      return past ? { json: past } : { status: 404, json: { code: 'unknown_session' } };
    },
    'GET /session/previous': async ({ url }) => {
      const previous = hub.previousOf(url.searchParams.get('sessionId') ?? '');
      if (!previous) throw new BadRequest('unknown session');
      return { json: previous };
    },
    // Every background task of the session, for Tâches' history.
    'GET /tasks/history': async ({ url }) => ({ json: { tasks: hub.tasksHistory(String(url.searchParams.get('sessionId') ?? '')) } }),
    'GET /tests/output': async ({ url }) => {
      const out = taskOutput(url.searchParams.get('sessionId'), url.searchParams.get('task'), Number(url.searchParams.get('from') ?? 0));
      return out ? { json: out } : { status: 404, json: { code: 'no_output' } };
    },
  };
}
