#!/usr/bin/env node
// What a Claude session used, and when, read from its transcript and its subagents' transcripts.
// Node built-ins only: the CLI and the board server both run this file.
//
// An entry carries a name, a path and a time, never a prompt, a tool's input or output, or a file's
// content.
import { createReadStream, existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KINDS = ['instructions', 'rule', 'skill', 'mcp', 'agent', 'command', 'tool', 'hook'];

// Measured on transcripts up to Claude Code 2.1.346. A type outside these sets is counted as
// unrecognised so a format change shows up instead of emptying the ledger.
const KNOWN_ROWS = new Set([
  'agent-name', 'agent-setting', 'ai-title', 'api-request', 'api-request-blob', 'api-request-route', 'api-request-shape',
  'artifact-autoreact-ledger', 'artifact-comment-monitor', 'assistant', 'atis-latch', 'attachment',
  'bridge-session', 'continued-in', 'cost-state', 'custom-title', 'data-flow-records', 'derived-from', 'dev-mods', 'file-history-delta',
  'file-history-snapshot', 'fork-context-ref', 'frame-link', 'isolation-latch', 'last-prompt', 'mode',
  'permission-mode', 'pr-link', 'queue-operation', 'session-owner', 'summary', 'system', 'tools-used', 'user',
]);
const KNOWN_ATTACHMENTS = new Set([
  'agent_listing_delta', 'auto_mode', 'command_permissions', 'compact_file_reference', 'credential_org',
  'critical_system_reminder', 'date', 'deferred_tools_delta', 'deferred_tools_record', 'dynamic_skill',
  'edited_text_file', 'environment', 'file', 'hook_additional_context', 'hook_cancelled', 'hook_success',
  'hook_system_message', 'inlined_image_paths', 'instructions', 'invoked_skills', 'language', 'mcp_instructions_delta', 'model',
  'nested_memory', 'prompt_snapshot', 'queued_command', 'read_truncation_notice', 'remote_session_change',
  'session_context', 'session_cron_carry', 'silent_turn_reminder', 'skill_listing', 'skill_mention',
  'task_reminder', 'task_status', 'thinking_drop', 'total_tokens_reminder',
]);

const COMMAND_NAME = /<command-name>([^<]+)<\/command-name>/;
const FILE_TOOLS = new Set(['Read', 'Edit', 'Write', 'NotebookEdit']);

export function findSessionFiles(projectsDir, sessionId) {
  if (!existsSync(projectsDir)) return { main: null, subagents: [] };
  for (const dir of readdirSync(projectsDir)) {
    const main = join(projectsDir, dir, `${sessionId}.jsonl`);
    if (!existsSync(main)) continue;
    const subDir = join(projectsDir, dir, sessionId, 'subagents');
    const subagents = existsSync(subDir)
      ? readdirSync(subDir).filter((f) => f.endsWith('.jsonl')).sort().map((f) => join(subDir, f))
      : [];
    return { main, subagents };
  }
  return { main: null, subagents: [] };
}

// The rules the setup installed, by file name: its reconcile step writes this manifest.
export function readInstalled(home) {
  try {
    return new Set(readFileSync(join(home, '.claude', 'rules', '.installed'), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean));
  } catch {
    return new Set();
  }
}

export function scopeOf(path, fileType, { home, installed }) {
  const claude = `${home}/.claude/`;
  if (fileType === 'AutoMem' || (path.startsWith(`${claude}projects/`) && path.includes('/memory/'))) return 'memory';
  if (fileType === 'Local' || basename(path) === 'CLAUDE.local.md') return 'local';
  if (fileType === 'Managed') return 'managed';
  if (path.startsWith(`${claude}rules/`)) return installed.has(basename(path)) ? 'team' : 'personal';
  if (path.startsWith(claude)) return 'personal';
  return 'repo';
}

// Complete lines only, each with the byte offset just past it: a line still being written stays
// for the next read.
async function* linesFrom(path, start) {
  let carry = Buffer.alloc(0);
  let pos = start;
  for await (const chunk of createReadStream(path, { start })) {
    const buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
    let from = 0;
    let nl;
    while ((nl = buf.indexOf(10, from)) !== -1) {
      pos += nl - from + 1;
      yield [buf.toString('utf8', from, nl), pos];
      from = nl + 1;
    }
    carry = buf.subarray(from);
  }
}

const agentIdOf = (path) => /agent-([^/]+)\.jsonl$/.exec(path)?.[1] ?? null;

function userText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter((c) => c.type === 'text').map((c) => c.text).join(' ');
  return '';
}

function entriesOfRow(row, ctx, state) {
  const at = row.timestamp;
  const out = [];
  if (row.type === 'attachment') {
    const a = row.attachment ?? {};
    if (a.type === 'instructions') {
      for (const f of a.files ?? []) {
        if (!f.path) continue;
        out.push({ at, kind: 'instructions', name: f.path, detail: [f.reason, f.changed ? 'changed' : null].filter(Boolean).join(', ') || undefined, scope: scopeOf(f.path, f.type ?? null, ctx) });
      }
    } else if (a.type === 'nested_memory' && a.path) {
      out.push({
        at, kind: 'rule', name: a.displayPath ?? a.path, scope: scopeOf(a.path, a.content?.type ?? null, ctx),
        detail: state.lastFile ? `probably triggered by ${state.lastFile}` : undefined,
      });
    } else if (a.type === 'hook_success' && a.hookName) {
      out.push({ at, kind: 'hook', name: a.hookName, detail: a.hookEvent });
    }
    return out;
  }
  if (row.type === 'user') {
    const agentId = row.toolUseResult?.agentId;
    if (agentId && Array.isArray(row.message?.content)) {
      for (const c of row.message.content) if (c.type === 'tool_result' && c.tool_use_id) state.spawned[c.tool_use_id] = agentId;
    }
    if (!row.isMeta) {
      const command = COMMAND_NAME.exec(userText(row.message?.content));
      if (command) out.push({ at, kind: 'command', name: command[1].trim() });
    }
    return out;
  }
  if (row.type !== 'assistant' || !Array.isArray(row.message?.content)) return out;
  for (const call of row.message.content) {
    if (call.type !== 'tool_use' || !call.name) continue;
    const input = call.input ?? {};
    if (call.name === 'Skill') out.push({ at, kind: 'skill', name: String(input.skill ?? '?') });
    else if (call.name === 'Task' || call.name === 'Agent') {
      out.push({ at, kind: 'agent', name: String(input.subagent_type ?? 'general-purpose'), detail: input.description, toolUseId: call.id });
    } else if (call.name.startsWith('mcp__')) {
      const [, server, ...tool] = call.name.split('__');
      out.push({ at, kind: 'mcp', name: `${server}/${tool.join('__')}` });
    } else {
      out.push({ at, kind: 'tool', name: call.name });
      if (FILE_TOOLS.has(call.name) && typeof input.file_path === 'string') state.lastFile = input.file_path;
    }
  }
  return out;
}

export async function readLedger(files, { offsets = {}, from = -Infinity, to = Infinity, home = homedir(), installed, maxEntries = Infinity } = {}) {
  const ctx = { home, installed: installed ?? readInstalled(home) };
  const entries = [];
  const next = {};
  const reset = [];
  const spawned = {};
  let unrecognised = 0;
  let cwd = null;
  for (const path of files.filter(Boolean)) {
    if (!existsSync(path)) continue;
    let start = offsets[path] ?? 0;
    if (start > statSync(path).size) {
      reset.push(path);
      start = 0;
    }
    next[path] = start;
    const agentId = agentIdOf(path);
    const state = { lastFile: null, spawned };
    for await (const [raw, end] of linesFrom(path, start)) {
      next[path] = end;
      let row;
      try {
        row = JSON.parse(raw);
      } catch {
        if (raw.trim()) unrecognised++;
        continue;
      }
      cwd ??= row.cwd ?? null;
      if (!KNOWN_ROWS.has(row.type) || (row.type === 'attachment' && !KNOWN_ATTACHMENTS.has(row.attachment?.type))) {
        unrecognised++;
        continue;
      }
      const atMs = Date.parse(row.timestamp);
      if (!(atMs >= from && atMs <= to)) {
        entriesOfRow(row, ctx, state);
        continue;
      }
      for (const e of entriesOfRow(row, ctx, state)) {
        for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
        entries.push(agentId ? { ...e, agentId } : e);
      }
    }
  }
  entries.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const counts = Object.fromEntries(KINDS.map((k) => [k, 0]));
  for (const e of entries) counts[e.kind]++;
  const kept = entries.length > maxEntries ? entries.slice(-maxEntries) : entries;
  return { entries: kept, offsets: next, counts, unrecognised, dropped: entries.length - kept.length, reset, spawned, cwd };
}

// One row per tool: kind, name, scope for files, count, first and last time.
export function summarise(entries) {
  const by = new Map();
  for (const e of entries) {
    const key = `${e.kind}\u0000${e.name}\u0000${e.scope ?? ''}`;
    const row = by.get(key) ?? { kind: e.kind, name: e.name, ...(e.scope ? { scope: e.scope } : {}), count: 0, first: e.at, last: e.at };
    row.count++;
    if (e.at < row.first) row.first = e.at;
    if (e.at > row.last) row.last = e.at;
    by.set(key, row);
  }
  return [...by.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.count - a.count || (a.name < b.name ? -1 : 1));
}

// A worktree resolves to its repo: `.../worktrees/<ticket>/spa` is spa, as skill-usage.mjs counts it.
export function repoOf(cwd) {
  if (!cwd) return null;
  const m = cwd.match(/\/(?:projects\/[^/]+|worktrees\/[^/]+)\/([^/]+)/);
  return m ? m[1] : basename(cwd) || null;
}

const HEAD_BYTES = 64 * 1024;
const TAIL_BYTES = 256 * 1024;

function slice(path, start, length) {
  return new Promise((resolve) => {
    const chunks = [];
    createReadStream(path, { start, end: start + length - 1 })
      .on('data', (c) => chunks.push(c))
      .on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      .on('error', () => resolve(''));
  });
}

const rowsOf = (text) => text.split('\n').flatMap((l) => {
  try {
    return [JSON.parse(l)];
  } catch {
    return [];
  }
});

// The head says where the session ran and when it started; the tail holds its latest title.
async function sessionHead(path) {
  const size = statSync(path).size;
  const head = rowsOf(await slice(path, 0, HEAD_BYTES));
  const tail = rowsOf(await slice(path, Math.max(0, size - TAIL_BYTES), TAIL_BYTES));
  const titled = [...head, ...tail];
  const named = titled.findLast((r) => r.type === 'agent-name' && r.agentName)?.agentName;
  const generated = titled.findLast((r) => r.type === 'ai-title' && r.aiTitle)?.aiTitle;
  return { cwd: head.find((r) => r.cwd)?.cwd ?? null, first: head.find((r) => r.timestamp)?.timestamp ?? null, title: named ?? generated ?? null };
}

export async function listSessions(projectsDir, cwd, limit = 30) {
  const repo = repoOf(cwd);
  if (!repo || !existsSync(projectsDir)) return [];
  const mains = [];
  for (const dir of readdirSync(projectsDir)) {
    let names = [];
    try {
      names = readdirSync(join(projectsDir, dir)).filter((f) => f.endsWith('.jsonl'));
    } catch {
      continue;
    }
    for (const f of names) {
      const path = join(projectsDir, dir, f);
      mains.push({ path, session: f.slice(0, -'.jsonl'.length), mtime: statSync(path).mtime.toISOString() });
    }
  }
  mains.sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
  const out = [];
  for (const m of mains) {
    if (out.length >= limit) break;
    const head = await sessionHead(m.path);
    if (repoOf(head.cwd) !== repo) continue;
    out.push({ session: m.session, title: head.title, first: head.first, last: m.mtime, mtime: m.mtime });
  }
  return out;
}

const LABELS = { rule: 'rules', skill: 'skills', mcp: 'MCP', agent: 'agents', command: 'commands', tool: 'tools', instructions: 'instructions', hook: 'hooks' };

export function countsLine(counts, unrecognised = 0, dropped = 0) {
  const parts = ['rule', 'skill', 'mcp', 'agent', 'command', 'tool', 'instructions', 'hook'].map((k) => `${LABELS[k]} ${counts[k] ?? 0}`);
  if (unrecognised) parts.push(`unrecognised rows: ${unrecognised}`);
  if (dropped) parts.push(`older entries not shown: ${dropped}`);
  return parts.join(' · ');
}

const clock = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '--:--:--' : [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
};

export function entryLine(e) {
  const name = e.scope ? `${e.name} [${e.scope}]` : e.name;
  return [clock(e.at), e.kind.padEnd(12), name, e.detail ?? '', e.agentId ? `(agent ${e.agentId})` : ''].filter(Boolean).join('  ');
}

const USAGE = `session-ledger: what a Claude session used, and when.

  session-ledger [session-id|--last] [--kind skill,mcp,rule] [--json]
  session-ledger --sessions [--cwd <dir>] [--json]
  session-ledger --session <id> [--offsets <json>] [--max-entries N] --json

With no session, the newest session of the current directory's repo.
Kinds: ${KINDS.join(', ')}.`;

async function main(argv) {
  const value = (flag) => {
    const i = argv.indexOf(flag);
    return i === -1 ? null : argv[i + 1] ?? null;
  };
  const has = (flag) => argv.includes(flag);
  if (has('--help') || has('-h')) {
    console.log(USAGE);
    return 0;
  }
  const home = homedir();
  const projectsDir = join(home, '.claude', 'projects');
  const json = has('--json');
  const cwd = value('--cwd') ?? process.cwd();
  if (has('--sessions')) {
    const sessions = await listSessions(projectsDir, cwd);
    console.log(json ? JSON.stringify(sessions) : sessions.map((s) => `${s.last.slice(0, 16).replace('T', ' ')}  ${s.session}  ${s.title ?? ''}`).join('\n'));
    return 0;
  }
  const valued = new Set(['--session', '--offsets', '--max-entries', '--kind', '--cwd']);
  const positional = argv.filter((a, i) => !a.startsWith('-') && !valued.has(argv[i - 1]));
  let session = value('--session') ?? positional[0] ?? null;
  if (!session) {
    session = (await listSessions(projectsDir, cwd, 1))[0]?.session ?? null;
    if (!session) {
      console.error(`no session found for the repo of ${cwd}`);
      return 1;
    }
  }
  const files = findSessionFiles(projectsDir, session);
  if (!files.main) {
    console.error(`no transcript for ${session}`);
    return 1;
  }
  const maxEntries = value('--max-entries') ? Number(value('--max-entries')) : Infinity;
  const offsets = value('--offsets') ? JSON.parse(value('--offsets')) : {};
  const result = await readLedger([files.main, ...files.subagents], { offsets, home, maxEntries });
  const kinds = value('--kind') ? value('--kind').split(',').map((k) => k.trim()) : null;
  const shown = kinds ? { ...result, entries: result.entries.filter((e) => kinds.includes(e.kind)) } : result;
  if (json) console.log(JSON.stringify(shown));
  else console.log([countsLine(result.counts, result.unrecognised, result.dropped), ...shown.entries.map(entryLine)].join('\n'));
  return 0;
}

const isEntryPoint = (() => {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (isEntryPoint) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    console.error(`session-ledger: ${e.message}`);
    process.exitCode = 2;
  });
}
