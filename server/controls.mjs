import { closeSync, openSync, readFileSync, readSync, statSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

// The session's model, effort, permission mode and connectors, read from what Claude Code already
// writes (the status-line input, the transcript), and changed the way the developer would in the terminal.

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
// Shift+Tab's cycle in a session started without --dangerously-skip-permissions.
export const MODES = ['default', 'acceptEdits', 'plan', 'auto'];
export const MODELS = ['opus', 'sonnet', 'haiku', 'fable'];

const COMMAND = /<command-name>\/([\w-]+)<\/command-name>[\s\S]*?<command-args>([^<]*)<\/command-args>/;
const parseList = (v) => { try { return Array.isArray(v) ? v : JSON.parse(v ?? '[]'); } catch { return []; } };

// Reads a transcript once, then only what was appended since: connectors are announced at the start
// and after each compaction, so a tail alone would miss them.
export function createTranscriptFacts() {
  const cache = new Map();
  return function factsOf(path) {
    let size;
    try { size = statSync(path).size; } catch { return null; }
    let f = cache.get(path);
    if (!f || size < f.offset) f = { offset: 0, rest: '', permission: null, effortArg: null, servers: new Map(), failed: new Map(), pending: new Set() };
    if (size > f.offset) {
      const fd = openSync(path, 'r');
      const buf = Buffer.alloc(size - f.offset);
      readSync(fd, buf, 0, buf.length, f.offset);
      closeSync(fd);
      const lines = (f.rest + buf.toString('utf8')).split('\n');
      f.rest = lines.pop();
      for (const line of lines) absorb(f, line);
      f.offset = size;
    }
    cache.set(path, f);
    return f;
  };
}

function absorb(f, line) {
  if (!line.includes('permissionMode') && !line.includes('command-name') && !line.includes('ffort level') && !line.includes('Mcp') && !line.includes('mcp')) return;
  let e;
  try { e = JSON.parse(line); } catch { return; }
  if (e.type === 'user' && e.permissionMode && !e.isSidechain) f.permission = { mode: e.permissionMode, at: Date.parse(e.timestamp ?? '') || 0 };
  const content = typeof e.message?.content === 'string' ? e.message.content : '';
  const command = COMMAND.exec(content);
  if (command?.[1] === 'effort') f.effortArg = command[2].trim() || f.effortArg;
  // The picker leaves no argument: its confirmation says what was chosen.
  const confirmed = /Set effort level to (\w+)|Effort level set to (auto)/.exec(content);
  if (confirmed) f.effortArg = confirmed[1] ?? confirmed[2];
  const a = e.type === 'attachment' ? e.attachment : null;
  if (!a) return;
  if (a.type === 'mcp_instructions_delta') {
    for (const name of parseList(a.addedNames)) f.servers.set(name, { ...(f.servers.get(name) ?? { name, tools: new Set() }), hasInstructions: true });
    for (const name of parseList(a.removedNames)) f.servers.delete(name);
  }
  if (a.type === 'deferred_tools_delta') {
    for (const tool of parseList(a.addedNames)) {
      const m = /^mcp__(.+?)__(.+)$/.exec(String(tool).split(':')[0]);
      if (!m) continue;
      const key = m[1];
      const s = f.servers.get(key) ?? { name: key, tools: new Set() };
      s.tools.add(m[2]);
      f.servers.set(key, s);
    }
    for (const s of parseList(a.failedMcpServers)) f.failed.set(s.name, s.errorCode || s.error || 'erreur');
    f.pending = new Set(parseList(a.pendingMcpServers).map((s) => s.name ?? s));
  }
}

// MCP tool prefixes are the server name with every non-word character turned into "_": the same
// server shows up once from its instructions ("claude.ai Slack") and once from its tools.
const keyOf = (name) => name.replace(/[^A-Za-z0-9_-]/g, '_').replace(/^plugin_/, 'plugin_');
export function connectorsOf(facts) {
  if (!facts) return [];
  const byKey = new Map();
  for (const s of facts.servers.values()) {
    const k = keyOf(s.name);
    const prev = byKey.get(k);
    byKey.set(k, { name: prev?.hasInstructions ? prev.name : s.hasInstructions ? s.name : prev?.name ?? s.name, tools: new Set([...(prev?.tools ?? []), ...s.tools]), hasInstructions: prev?.hasInstructions || s.hasInstructions });
  }
  // A claude.ai connector that only offers its sign-in tools is listed, not usable.
  const isSignInOnly = (tools) => tools.size > 0 && [...tools].every((t) => t === 'authenticate' || t === 'complete_authentication');
  const list = [...byKey.values()].map((s) => ({ name: s.name.replace(/^claude_ai_/, 'claude.ai ').replace(/_/g, ' '), state: isSignInOnly(s.tools) ? 'signin' : 'connected', tools: isSignInOnly(s.tools) ? 0 : s.tools.size }));
  for (const [name, why] of facts.failed) list.push({ name, state: 'failed', why });
  for (const name of facts.pending) list.push({ name, state: 'pending' });
  const ORDER = { failed: 0, connected: 1, pending: 2, signin: 3 };
  return list.sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.name.localeCompare(b.name));
}

export function createControls({ herdr, transcriptPath, statusInputOf, settingsPath = join(process.env.CLAUDE_HOME || join(homedir(), '.claude'), 'settings.json'), now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const factsOf = createTranscriptFacts();
  // Shift+Tab presses Claudar sent since the transcript last recorded the mode: Claude Code does
  // not show the mode when a custom status line is set, so Claudar counts its own.
  const presses = new Map();

  function permissionOf(sessionId, facts) {
    const base = facts?.permission ?? null;
    const p = presses.get(sessionId);
    const counted = p && (!base || p.at > base.at) ? p.count : 0;
    const start = MODES.indexOf(base?.mode ?? 'default');
    if (start < 0) return { mode: base?.mode ?? null, isKnown: Boolean(base) };
    return { mode: MODES[(start + counted) % MODES.length], isKnown: Boolean(base) };
  }

  function state(sessionId) {
    const facts = factsOf(transcriptPath(sessionId));
    const input = statusInputOf(sessionId) ?? {};
    const level = input.effort?.level ?? null;
    const isAuto = !facts?.effortArg || facts.effortArg === 'auto';
    return {
      model: { id: input.model?.id ?? null, name: input.model?.display_name ?? null },
      effort: { level, isAuto },
      permission: permissionOf(sessionId, facts),
      connectors: connectorsOf(facts),
    };
  }

  return {
    state,
    async setEffort(row, target) {
      if (target === 'auto') return herdr.prompt(row.pane, '/effort auto');
      const to = EFFORTS.indexOf(target);
      if (to < 0) throw Object.assign(new Error('effort'), { status: 400, code: 'effort' });
      const from = EFFORTS.indexOf(state(row.sessionId).effort.level ?? 'medium');
      // The picker starts on the level in use; « s » keeps the choice to this session only.
      await herdr.prompt(row.pane, '/effort');
      await wait(700);
      const steps = to - (from < 0 ? 1 : from);
      if (steps) await herdr.sendKeys(row.pane, Array(Math.abs(steps)).fill(steps > 0 ? 'Right' : 'Left'));
      await wait(200);
      await herdr.sendKeys(row.pane, ['s']);
    },
    async setModel(row, model) {
      if (!MODELS.includes(model)) throw Object.assign(new Error('model'), { status: 400, code: 'model' });
      // /model saves itself as the default of every new session: Claudar puts the default back.
      let before = null;
      try { before = JSON.parse(readFileSync(settingsPath, 'utf8')); } catch {}
      await herdr.prompt(row.pane, `/model ${model}`);
      await wait(1500);
      const screen = await herdr.read(row.pane, { source: 'visible', format: 'text' });
      if (/Switch model\?/.test(screen ?? '')) { await herdr.sendKeys(row.pane, ['Enter']); await wait(800); }
      if (!before) return;
      let after = null;
      try { after = JSON.parse(readFileSync(settingsPath, 'utf8')); } catch { return; }
      if (after.model === before.model) return;
      if (before.model === undefined) delete after.model; else after.model = before.model;
      writeFileSync(`${settingsPath}.tmp`, `${JSON.stringify(after, null, 2)}\n`);
      renameSync(`${settingsPath}.tmp`, settingsPath);
    },
    async setPermission(row, mode) {
      const to = MODES.indexOf(mode);
      if (to < 0) throw Object.assign(new Error('mode'), { status: 400, code: 'mode' });
      const { mode: current } = state(row.sessionId).permission;
      const from = MODES.indexOf(current ?? 'default');
      const steps = (to - (from < 0 ? 0 : from) + MODES.length) % MODES.length;
      if (!steps) return;
      await herdr.sendKeys(row.pane, Array(steps).fill('Shift+Tab'));
      const p = presses.get(row.sessionId);
      const facts = factsOf(transcriptPath(row.sessionId));
      const stale = !p || (facts?.permission && facts.permission.at >= p.at);
      presses.set(row.sessionId, { count: (stale ? 0 : p.count) + steps, at: now() });
    },
  };
}
