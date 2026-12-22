import { isTestCommand } from './testruns.mjs';

const resultText = (c) => (typeof c?.content === 'string' ? c.content : (c?.content ?? []).map((p) => p?.text ?? '').join('\n'));

// Every Bash command of the session, newest first: the Scripts console. Test runs belong to Tests,
// background commands to Tâches.
export function scriptRunsOf(lines, limit = 500) {
  const runs = new Map();
  for (const line of lines) {
    if (line?.isSidechain) continue;
    const content = Array.isArray(line?.message?.content) ? line.message.content : [];
    for (const c of content) {
      if (c?.type === 'tool_use' && c.name === 'Bash' && typeof c.input?.command === 'string' && !isTestCommand(c.input.command)) {
        runs.set(c.id, { id: c.id, at: line.timestamp ?? null, command: c.input.command, description: c.input.description ?? null, isBackground: Boolean(c.input.run_in_background), task: null, state: 'running', endedAt: null, output: null });
      } else if (c?.type === 'tool_result' && runs.has(c.tool_use_id)) {
        const run = runs.get(c.tool_use_id);
        const text = resultText(c);
        const background = run.isBackground ? /with ID: ([a-z0-9]+)/.exec(text) : null;
        if (background) { run.task = background[1]; continue; }
        run.endedAt = line.timestamp ?? null;
        run.output = text;
        run.state = c.is_error ? 'failed' : 'ended';
      }
    }
  }
  const isInTasks = (r) => r.isBackground && (r.task || r.state === 'running');
  return [...runs.values()].filter((r) => !isInTasks(r)).reverse().slice(0, limit);
}

// The command a Claude Code shell runs: the last `eval '…'` of its command line, unquoted.
export function commandOfShell(cmdline) {
  const m = /&& eval '((?:[^']|'"'"')*)' < \/dev\/null/.exec(String(cmdline ?? ''));
  return m ? m[1].replaceAll(`'"'"'`, "'") : null;
}

// The live output file of each running run: first the task whose shell runs that very command (a
// hook may have prefixed it), then a background run's named task, then the rest in start order. A
// foreground run left without one has finished writing and waits for its result: not live.
export function assignTasks(runs, tasks) {
  const free = [...tasks].sort((a, b) => a.bornAt - b.bornAt);
  const taken = new Set();
  const taskOf = new Map();
  const running = runs.filter((r) => r.state === 'running').sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const r of running) {
    const t = r.command ? free.find((x) => !taken.has(x.task) && x.command && x.command.includes(r.command)) : null;
    if (t) { taken.add(t.task); taskOf.set(r.id, t.task); }
  }
  for (const r of running) {
    if (taskOf.has(r.id) || !(r.isBackground && r.task)) continue;
    if (free.some((x) => x.task === r.task)) { taken.add(r.task); taskOf.set(r.id, r.task); }
  }
  for (const r of running) {
    if (taskOf.has(r.id) || (r.isBackground && r.task)) continue;
    const t = free.find((x) => !taken.has(x.task) && !x.command);
    if (t) { taken.add(t.task); taskOf.set(r.id, t.task); }
  }
  return runs.map((r) => {
    if (r.state !== 'running') return r;
    const task = taskOf.get(r.id) ?? (r.isBackground ? r.task : null);
    return { ...r, task, isLive: taskOf.has(r.id) };
  });
}

// The bottom tabs keep what ended in the last ten minutes beside what runs; the history has the rest.
export const RECENT_MS = 10 * 60_000;
export const recentlyEnded = (runs, { now = Date.now(), recentMs = RECENT_MS } = {}) =>
  runs.filter((r) => r.state !== 'running' && r.endedAt && now - Date.parse(r.endedAt) < recentMs);
