import { isTestCommand } from './testruns.mjs';

// What a session left running in the background, read from its transcript as it grows: commands
// started with run_in_background, Monitor watches and background agents. A task is started by a
// tool call, named by that call's result, and ended by the <task-notification> Claude Code sends
// (completed, failed, stopped, killed) or by TaskStop. A Monitor also ends when it expires.
const NOTIFICATION = /<task-notification>([\s\S]*?)<\/task-notification>/g;
const tagOf = (body, tag) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(body)?.[1]?.trim() ?? null;
const resultText = (c) => (typeof c?.content === 'string' ? c.content : (c?.content ?? []).map((p) => p?.text ?? '').join('\n'));
const KEPT_ENDED = 40;

export const emptyTasks = () => ({ byUse: new Map(), byId: new Map(), foreground: null });

function kindOf(use) {
  if (use.name === 'Monitor') return 'monitor';
  if (use.name === 'Bash' && use.input?.run_in_background) return 'command';
  if ((use.name === 'Agent' || use.name === 'Task') && use.input?.run_in_background !== false) return 'agent';
  return null;
}

// Every string of a line that carries a notification: they come as user messages, queued
// commands or request blobs depending on when Claude Code delivered them.
function notificationTexts(value, found = []) {
  if (typeof value === 'string') { if (value.includes('<task-notification>')) found.push(value); }
  else if (Array.isArray(value)) for (const v of value) notificationTexts(v, found);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) notificationTexts(v, found);
  return found;
}

const durationMs = (text) => {
  const m = /expires in (?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+)s)?/.exec(text);
  return m && (m[1] || m[2] || m[3]) ? ((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 1000 : null;
};

function end(task, state, at, summary) {
  if (task.state !== 'running') return;
  task.state = state;
  task.endedAt = at;
  if (summary) task.summary = summary;
}

export function applyTaskLine(tasks, line) {
  const at = line?.timestamp ?? null;
  const content = Array.isArray(line?.message?.content) ? line.message.content : [];
  for (const c of content) {
    if (c?.type === 'tool_use') {
      if (c.name === 'TaskStop') {
        const task = tasks.byId.get(String(c.input?.task_id ?? c.input?.shell_id ?? ''));
        if (task) end(task, 'stopped', at);
        continue;
      }
      const kind = kindOf(c);
      if (kind) tasks.byUse.set(c.id, { kind, isAsyncAsked: c.input?.run_in_background === true, description: c.input?.description ?? c.input?.command?.slice(0, 120) ?? kind, command: c.input?.command ?? null, startedAt: at, agentType: c.input?.subagent_type ?? null });
      else if (c.name === 'Bash' && typeof c.input?.command === 'string') tasks.foreground = { id: c.id, command: c.input.command, description: c.input.description ?? null, startedAt: at };
    } else if (c?.type === 'tool_result' && tasks.foreground?.id === c.tool_use_id) {
      tasks.foreground = null;
    } else if (c?.type === 'tool_result' && tasks.byUse.has(c.tool_use_id)) {
      const { isAsyncAsked, ...started } = tasks.byUse.get(c.tool_use_id);
      tasks.byUse.delete(c.tool_use_id);
      const text = resultText(c);
      const id = /with ID: ([a-z0-9]+)/.exec(text)?.[1] ?? /\(task ([a-z0-9]+)/.exec(text)?.[1] ?? /agentId: ([a-z0-9]+)/.exec(text)?.[1];
      if (!id || c.is_error) continue;
      // Claude Code runs an agent in the background without the flag; only the result tells.
      if (started.kind === 'agent' && !isAsyncAsked && !text.startsWith('Async agent launched')) continue;
      const ttl = started.kind === 'monitor' ? durationMs(text) : null;
      tasks.byId.set(id, { id, ...started, toolUseId: c.tool_use_id, state: 'running', endedAt: null, summary: null, lastEvent: null, lastEventAt: null, expiresAt: ttl && at ? new Date(Date.parse(at) + ttl).toISOString() : null });
    }
  }
  if (line?.type === 'assistant') return tasks;
  for (const text of notificationTexts(line)) {
    for (const m of text.matchAll(NOTIFICATION)) {
      const task = tasks.byId.get(tagOf(m[1], 'task-id') ?? '');
      if (!task) continue;
      const status = tagOf(m[1], 'status');
      if (status) end(task, status, at, tagOf(m[1], 'summary'));
      else { task.lastEvent = tagOf(m[1], 'event')?.slice(0, 300) ?? null; task.lastEventAt = at; }
    }
  }
  if (tasks.byId.size > KEPT_ENDED * 2) {
    const ended = [...tasks.byId.values()].filter((t) => t.state !== 'running');
    for (const t of ended.slice(0, ended.length - KEPT_ENDED)) tasks.byId.delete(t.id);
  }
  return tasks;
}

// The tasks as they stand now. A command or a watch whose process is gone has finished even
// before its notification arrives (Claude Code sends it at the session's next turn); an agent
// is running while its own transcript says so (isAgentRunning).
export function tasksNow(tasks, { liveIds = null, isAgentRunning = () => null, now = Date.now(), recentMs = 10 * 60_000 } = {}) {
  return [...tasks.byId.values()].map((t) => {
    if (t.state !== 'running') return t;
    if (t.kind === 'monitor' && t.expiresAt && Date.parse(t.expiresAt) <= now) return { ...t, state: 'expired', endedAt: t.expiresAt };
    if (t.kind === 'agent') { const running = isAgentRunning(t.id); return running === false ? { ...t, state: 'completed' } : t; }
    // Only a command writes its own output file; a watch has no such process and ends by expiry or notification.
    if (t.kind === 'command' && liveIds && !liveIds.has(t.id) && now - Date.parse(t.startedAt ?? 0) > 10_000) return { ...t, state: 'completed' };
    return t;
  }).filter((t) => t.state === 'running' || now - Date.parse(t.endedAt ?? t.startedAt ?? 0) < recentMs)
    .sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || Date.parse(b.startedAt ?? 0) - Date.parse(a.startedAt ?? 0));
}

// What a session has at work right now, for the menu under its row: the command it waits on
// (once it has run a few seconds, so a quick git status never flickers in), its background
// commands and watches, and its running agents. A command is a test when a test runner runs it;
// otherwise a background one is a task (the Tasks tab) and a foreground one a script (Scripts).
const RUN_ORDER = { test: 0, script: 1, task: 2, watch: 3, agent: 4 };
export function runningOf({ status, tasks = [], foreground = null, subagents = [], now = Date.now(), minForegroundMs = 5000 }) {
  const kindOfCommand = (command, otherwise) => (isTestCommand(command) ? 'test' : otherwise);
  const out = [];
  const isAtWork = !['idle', 'done'].includes(status);
  if (isAtWork && foreground && now - Date.parse(foreground.startedAt ?? now) >= minForegroundMs) {
    out.push({ kind: kindOfCommand(foreground.command, 'script'), id: foreground.id, text: foreground.description ?? foreground.command.slice(0, 120), startedAt: foreground.startedAt });
  }
  for (const t of tasks.filter((x) => x.state === 'running')) {
    const kind = t.kind === 'agent' ? 'agent' : t.kind === 'monitor' ? 'watch' : kindOfCommand(t.command ?? '', 'task');
    out.push({ kind, id: t.id, text: t.description, startedAt: t.startedAt });
  }
  for (const a of subagents.filter((x) => x.isRunning && !out.some((o) => o.id === x.id))) out.push({ kind: 'agent', id: a.id, text: a.description, startedAt: a.startedAt ?? null });
  return out.map((o, i) => ({ o, i })).sort((x, y) => RUN_ORDER[x.o.kind] - RUN_ORDER[y.o.kind] || x.i - y.i).map(({ o }) => o);
}
