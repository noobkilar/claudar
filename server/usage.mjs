import { parseContextReport } from './contextreport.mjs';
export const PING_REPLY_TOKENS = 20;
const SMALL_WINDOW = 200_000;
const LARGE_WINDOW = 1_000_000;

// List-price ratios to the input price. cacheWrite counts every cache write, cacheWrite1h the part
// of it written to the 1-hour cache.
const CACHE_READ_RATIOS = [[/(fable|mythos)-5-[12]/, 0.025], [/(opus|sonnet)-5-5/, 0.05]];
const cacheReadRatio = (model) => CACHE_READ_RATIOS.find(([re]) => re.test(String(model ?? '')))?.[1] ?? 0.1;

export const weightedTokens = ({ input = 0, output = 0, cacheRead = 0, cacheWrite = 0, cacheWrite1h = 0 }, model) =>
  input + output + cacheReadRatio(model) * cacheRead + 1.25 * (cacheWrite - cacheWrite1h) + 2 * cacheWrite1h;

// Claude Code runs the 5-family models and any "[1m]" id on a million-token window.
export function contextWindowFor(model) {
  if (!model) return SMALL_WINDOW;
  return /\[1m\]|-5-\d/.test(model) ? LARGE_WINDOW : SMALL_WINDOW;
}

export const pingIntervalMs = (ttl) => (ttl === '1h' ? 3_300_000 : 240_000);

export const keepAliveCostPerHour = ({ contextTokens, ttl }) => (3_600_000 / pingIntervalMs(ttl)) * (0.1 * contextTokens + PING_REPLY_TOKENS);

function resultLength(content) {
  if (typeof content === 'string') return content.length;
  if (Array.isArray(content)) return content.reduce((n, c) => n + (typeof c?.text === 'string' ? c.text.length : 0), 0);
  return 0;
}

import { toolSummary } from './conversation.mjs';

const dayOf = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function textLength(content) {
  if (typeof content === 'string') return content.length;
  if (!Array.isArray(content)) return 0;
  return content.reduce((n, c) => n + (typeof c?.text === 'string' ? c.text.length : typeof c?.thinking === 'string' ? c.thinking.length : 0), 0);
}

// Text Claude Code adds as a user line (a skill's body, a hook's context): not something the developer typed.
function injectedCause(text) {
  const skill = /^Base directory for this skill: \S*\/([^/\s]+)\s*$/m.exec(text);
  return skill ? { kind: 'skill', name: skill[1] } : { kind: 'injected', label: text.slice(0, 80) };
}

// What a growth keeps of the additions behind it, largest first, for the detail view.
const MAX_ADDED = 12;

export function createUsageTracker() {
  let baseContext = null;
  let floorAfterCompact = null;
  let isAfterCompact = false;
  const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let weightedTotal = 0;
  const seenMessageIds = new Set();
  const growth = [];
  let lastContext = 0;
  const byDay = new Map();
  const toolsById = new Map();
  // What was added to the context since the last request: the next request's growth is theirs.
  let pending = [];
  let turnOutput = 0;
  const spends = [];
  let ttl = null;
  let model = null;
  // The last /context the session ran, with the context size at that moment.
  let contextReport = null;

  function pushAssistant(line) {
    const usage = line.message?.usage;
    const isNewRequest = usage && !seenMessageIds.has(line.message.id);
    if (isNewRequest) {
      if (line.message.id) seenMessageIds.add(line.message.id);
      const spent = { input: usage.input_tokens ?? 0, output: usage.output_tokens ?? 0, cacheRead: usage.cache_read_input_tokens ?? 0, cacheWrite: usage.cache_creation_input_tokens ?? 0 };
      for (const k of Object.keys(totals)) totals[k] += spent[k];
      turnOutput += spent.output;
      const created = usage.cache_creation ?? {};
      const weighted = weightedTokens({ ...spent, cacheWrite1h: created.ephemeral_1h_input_tokens ?? 0 }, line.message.model);
      weightedTotal += weighted;
      const day = dayOf(line.timestamp);
      if (day) byDay.set(day, (byDay.get(day) ?? 0) + weighted);
      const at = Date.parse(line.timestamp);
      if (!Number.isNaN(at)) spends.push([at, weighted]);
      if (created.ephemeral_1h_input_tokens > 0) ttl = '1h';
      else if (created.ephemeral_5m_input_tokens > 0) ttl = '5m';
      if (line.message.model && !line.message.model.startsWith('<')) model = line.message.model;
      const context = spent.input + spent.cacheRead + spent.cacheWrite;
      if (lastContext > 0 && context > lastContext) growth.push({ uuid: line.uuid, at: line.timestamp, tokens: context - lastContext, cause: causeOf(pending), before: lastContext, after: context, added: [...pending].sort((a, b) => b.size - a.size).slice(0, MAX_ADDED) });
      if (baseContext == null) baseContext = context;
      if (isAfterCompact) { floorAfterCompact = context; isAfterCompact = false; }
      lastContext = context;
      pending = [];
    }
    for (const c of Array.isArray(line.message?.content) ? line.message.content : []) {
      if (c?.type === 'tool_use') toolsById.set(c.id, { name: c.name, label: toolSummary(c.input) });
    }
    const replied = textLength(line.message?.content);
    if (replied) pending.push({ uuid: line.uuid, size: replied, cause: { kind: 'reply' } });
  }

  function pushUser(line) {
    const content = line.message?.content;
    if (typeof content === 'string' && !line.isMeta) turnOutput = 0;
    if (typeof content === 'string') return void pending.push({ uuid: line.uuid, size: content.length, cause: line.isMeta ? injectedCause(content) : { kind: 'prompt', label: content.slice(0, 80) } });
    if (!Array.isArray(content)) return;
    for (const c of content) {
      if (c?.type === 'tool_result') {
        const tool = toolsById.get(c.tool_use_id);
        pending.push({ uuid: line.uuid, size: resultLength(c.content), cause: { kind: 'tool', name: tool?.name ?? 'outil', label: tool?.label ?? '', toolUseId: c.tool_use_id } });
      } else if (c?.type === 'text' && c.text) {
        if (!line.isMeta) turnOutput = 0;
        pending.push({ uuid: line.uuid, size: c.text.length, cause: line.isMeta ? injectedCause(c.text) : { kind: 'prompt', label: c.text.slice(0, 80) } });
      } else if (c?.type === 'image') pending.push({ uuid: line.uuid, size: 6000, cause: { kind: 'image' } });
    }
  }

  function causeOf(added) {
    if (!added.length) return { kind: 'unknown', others: 0 };
    const top = added.reduce((a, b) => (b.size > a.size ? b : a));
    return { ...top.cause, others: added.length - 1 };
  }

  return {
    push(line) {
      if (!line || line.isSidechain) return;
      if (line.type === 'system' && line.subtype === 'compact_boundary') { isAfterCompact = true; return; }
      if (line.type === 'assistant') pushAssistant(line);
      else if (line.type === 'user') {
        const text = typeof line.message?.content === 'string' ? line.message.content : null;
        const report = line.isMeta && text?.startsWith('## Context Usage') ? parseContextReport(text) : null;
        if (report) contextReport = { ...report, at: line.timestamp ?? null, contextThen: lastContext };
        pushUser(line);
      }
    },
    contextReport: () => contextReport,
    totals: () => ({ ...totals, weighted: weightedTotal }),
    contextTokens: () => lastContext,
    // What the session costs before any work: its first request's context (instructions, memory, first prompt).
    baseContext: () => baseContext,
    // The context the last compaction left: the first request after it.
    floorAfterCompact: () => floorAfterCompact,
    contextFill() {
      const window = Math.max(contextWindowFor(model), lastContext > SMALL_WINDOW ? LARGE_WINDOW : 0);
      return Math.min(1, lastContext / window);
    },
    ttl: () => ttl,
    model: () => model,
    turnOutput: () => turnOutput,
    spentSince: (ms) => spends.reduce((n, [at, w]) => (at >= ms ? n + w : n), 0),
    spentBetween: (from, to) => spends.reduce((n, [at, w]) => (at >= from && at <= to ? n + w : n), 0),
    byDay: () => [...byDay].map(([day, weighted]) => ({ day, weighted })).sort((a, b) => b.day.localeCompare(a.day)),
    biggest: (n) => [...growth].sort((a, b) => b.tokens - a.tokens).slice(0, n),
  };
}
