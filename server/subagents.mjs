import { statSync, readFileSync } from 'node:fs';
import { Tail, subagentsOf } from './transcripts.mjs';
import { skillUsesOf, skillHome } from './skills.mjs';
import { rulesOf, createRuleTracker } from './rules.mjs';
import { weightedTokens, createUsageTracker } from './usage.mjs';
import { entriesOf } from './conversation.mjs';

const ANSWER_CHARS = 600;

// What one subagent did, read from its own transcript, for its parent session to show.
function digestOf(agent) {
  const lines = new Tail(agent.path).read();
  const tools = {};
  const skills = [];
  const rules = new Set();
  let weighted = 0;
  let answer = '';
  let first = null;
  let last = null;
  for (const raw of lines) {
    const line = { ...raw, isSidechain: false };
    if (line.timestamp) {
      first ??= line.timestamp;
      last = line.timestamp;
    }
    skills.push(...skillUsesOf(line));
    for (const r of rulesOf(line)) rules.add(r.path);
    if (line.type !== 'assistant') continue;
    const u = line.message?.usage;
    if (u) weighted += weightedTokens({ input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheWrite1h: u.cache_creation?.ephemeral_1h_input_tokens ?? 0 }, line.message?.model);
    for (const c of Array.isArray(line.message?.content) ? line.message.content : []) {
      if (c?.type === 'tool_use') tools[c.name] = (tools[c.name] ?? 0) + 1;
      if (c?.type === 'text' && c.text?.trim()) answer = c.text.trim();
    }
  }
  const meta = agent.meta ?? {};
  return {
    id: agent.id,
    description: meta.description ?? agent.id,
    agentType: meta.agentType ?? null,
    model: meta.model ?? null,
    toolUseId: meta.toolUseId ?? null,
    isRunning: meta.finished !== true,
    startedAt: first,
    durationMs: first && last ? Date.parse(last) - Date.parse(first) : null,
    tools,
    skills: skills.map((k) => ({ ...k, home: skillHome(k.name, k.cwd ?? '') })),
    rules: [...rules],
    weighted: Math.round(weighted),
    answer: answer.length > ANSWER_CHARS ? `${answer.slice(0, ANSWER_CHARS)}…` : answer,
  };
}

// A digest is read again only when its transcript or its meta changed: a session with many
// finished subagents costs a stat per subagent, not a full parse, on every batch of entries.
const cache = new Map();
const MAX_CACHED = 2000;
const versionOf = (agent) => { try { const st = statSync(agent.path); return `${st.size}:${st.mtimeMs}:${agent.meta?.finished === true}`; } catch { return null; } };

export function subagentDigests(path) {
  return subagentsOf(path).map((agent) => {
    const version = versionOf(agent);
    const hit = cache.get(agent.path);
    if (hit && version && hit.version === version) return hit.digest;
    const digest = digestOf(agent);
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value);
    if (version) cache.set(agent.path, { version, digest });
    return digest;
  });
}

// The agents above one, outermost first: each is the one whose transcript holds the call that started
// the next. None holds the call of an agent the session itself started.
function parentsOf(agents, agent) {
  const texts = new Map();
  const textOf = (a) => { if (!texts.has(a.id)) { try { texts.set(a.id, readFileSync(a.path, 'utf8')); } catch { texts.set(a.id, ''); } } return texts.get(a.id); };
  const chain = [];
  let child = agent;
  while (child.meta?.toolUseId) {
    const call = `"id":"${child.meta.toolUseId}"`;
    const parent = agents.find((a) => a.id !== child.id && !chain.some((c) => c.id === a.id) && textOf(a).includes(call));
    if (!parent) break;
    chain.unshift({ id: parent.id, title: parent.meta?.description ?? parent.id });
    child = parent;
  }
  return chain;
}

// One subagent in the shape of a session view, so the page shows it with the same conversation and
// the same addons (stats, advice, rules, skills) as a session, computed on its own transcript.
export function subagentView(parentPath, agentId) {
  const agents = subagentsOf(parentPath);
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) return null;
  const usage = createUsageTracker();
  const rules = [];
  const tracker = createRuleTracker();
  const skills = [];
  const entries = [];
  for (const raw of new Tail(agent.path).read()) {
    const line = { ...raw, isSidechain: false };
    usage.push(line);
    rules.push(...tracker.push(line));
    skills.push(...skillUsesOf(line));
    entries.push(...entriesOf(line));
  }
  return {
    id: agent.id,
    parents: parentsOf(agents, agent),
    meta: agent.meta ?? null,
    digest: digestOf(agent),
    entries,
    usage: { ...usage.totals(), contextTokens: usage.contextTokens(), baseContext: usage.baseContext(), floorAfterCompact: usage.floorAfterCompact(), contextFill: usage.contextFill(), ttl: usage.ttl(), model: usage.model(), biggest: usage.biggest(10), byDay: usage.byDay(), turnOutput: usage.turnOutput(), pings: 0 },
    rules,
    skills: skills.map((k) => ({ ...k, home: skillHome(k.name, k.cwd ?? '') })),
    subagents: [],
    limitShare: null,
  };
}
