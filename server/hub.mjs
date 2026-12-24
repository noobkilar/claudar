import { subagentDigests } from './subagents.mjs';
import { emptyTasks, applyTaskLine, tasksNow, runningOf } from './bgtasks.mjs';
import { liveTasks } from './tests.mjs';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Tail, transcriptPath, projectsRoot, recentSubagents } from './transcripts.mjs';
import { createPingFilter } from './pings.mjs';
import { entriesOf } from './conversation.mjs';
import { createUsageTracker } from './usage.mjs';
import { readStatus, fittedRate } from './limits.mjs';
import { transcriptFacts } from './recent.mjs';
import { createRuleTracker } from './rules.mjs';
import { skillUsesOf, skillHome } from './skills.mjs';
import { rowOf, orderRows, dayTotal } from './sessions.mjs';
import { decorate } from './keepalive.mjs';
import { subjectOf } from './recent.mjs';
import { basename } from 'node:path';
import { clearedFromOf, headClearedFromOf, isConversationLine, lineageOf } from './cleared.mjs';
import { ticketOf } from './worktrees.mjs';
import { createLaunchTracker } from './spawned.mjs';

const TODO = /\[todo:([0-9a-f]{6})\]/;

const MAX_ENTRIES = 3000;
const RETRY_MS = 2000;
// A closed session stays readable for a while, then its entries are let go.
const GONE_KEPT_MS = 30 * 60_000;

const localDay = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

function readJson(path) {
  try {
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  } catch {
    return null;
  }
}

function newSession(sessionId) {
  return {
    sessionId,
    path: null,
    tail: null,
    filter: createPingFilter(),
    usage: createUsageTracker(),
    today: createUsageTracker(),
    entries: [],
    rules: [],
    ruleTracker: createRuleTracker(),
    skills: [],
    lastActivityAt: null,
    hasHumanPrompt: false,
    bornAt: null,
    launchTracker: createLaunchTracker(),
    clearedFrom: [],
    hasConversation: false,
    isClearAnnounced: false,
    pendingQuestionId: null,
    isRemoteReachable: false,
    reading: null,
    pane: null,
    agent: null,
    readingKey: 'null',
  };
}

// The AskUserQuestion still waiting for its answer, from the transcript: its tool_result closes it.
export function pendingQuestionAfter(pending, line) {
  const content = Array.isArray(line?.message?.content) ? line.message.content : [];
  if (line?.isSidechain) return pending;
  if (line?.type === 'assistant') {
    const ask = content.find((c) => c?.type === 'tool_use' && c.name === 'AskUserQuestion');
    if (ask) return ask.id;
  }
  if (line?.type === 'user' && pending && content.some((c) => c?.type === 'tool_result' && c.tool_use_id === pending)) return null;
  return pending;
}

// A Claude Code waiting on a startup dialog (trusting a new folder): it has no session id until it is answered.
export const heldOf = (snapshot) => (snapshot?.agents ?? [])
  .filter((a) => a.agent === 'claude' && a.agent_status === 'blocked' && !a.agent_session?.value)
  .map((a) => ({ pane: a.pane_id, cwd: a.cwd ?? null, workspaceId: a.workspace_id ?? (String(a.pane_id).split(':')[0] || null) }));

export function createHub({ herdr, root = projectsRoot(), readingDir, now = Date.now, pollMs = 1000, keepAlive = {}, familyOf = () => [], onHerdrDown = () => {}, onNewSession = () => {}, inactiveAddonsOf = () => [] }) {
  const hub = new EventEmitter();
  const sessions = new Map();
  // What a forgotten session spent: the limit's rate is fitted over every session.
  const spentByGone = new Map();
  let herdrUp = true;
  let timer = null;
  let lastRowsKey = '';

  // A session open across midnight starts its day again from zero.
  function todayOf(s) {
    const day = localDay(new Date(now()).toISOString());
    if (s.todayDay !== day) {
      s.today = createUsageTracker();
      s.todayDay = day;
    }
    return day;
  }

  const clearParents = new Map();
  function clearParentsOf(sessionId) {
    if (!clearParents.has(sessionId)) {
      const path = transcriptPath(sessionId, { root });
      if (!path) return [];
      clearParents.set(sessionId, headClearedFromOf(path));
    }
    return clearParents.get(sessionId);
  }

  function ingest(s, line) {
    s.hasConversation ||= isConversationLine(line);
    const parents = s.hasConversation ? [] : clearedFromOf(line);
    if (parents.length) s.clearedFrom = lineageOf([...s.clearedFrom, ...parents], clearParentsOf, s.sessionId);
    // Claude Code appends timestamped notices (a plugin installed) to every open transcript: only a turn is activity.
    if (line.timestamp && (isConversationLine(line) || !s.lastActivityAt)) s.lastActivityAt = line.timestamp;
    if (line.timestamp) s.bornAt ??= Date.parse(line.timestamp);
    s.launchTracker.push(line);
    if (line.gitBranch) s.branch = line.gitBranch;
    s.pendingQuestionId = pendingQuestionAfter(s.pendingQuestionId, line);
    if (line.type === 'attachment' && line.attachment?.type === 'remote_session_change') s.isRemoteReachable = Boolean(line.attachment.url);
    s.rules.push(...s.ruleTracker.push(line));
    applyTaskLine(s.tasks ??= emptyTasks(), line);
    if (!s.filter.accept(line)) return [];
    s.usage.push(line);
    if (localDay(line.timestamp) === todayOf(s)) s.today.push(line);
    s.skills.push(...skillUsesOf(line));
    const entries = entriesOf(line);
    if (entries.some((e) => e.kind === 'command' || (e.kind === 'prompt' && !e.isPasted))) s.hasHumanPrompt = true;
    if (!s.todo) for (const e of entries) if (e.kind === 'prompt') s.todo = TODO.exec(e.text)?.[1] ?? null;
    return entries;
  }

  function readSession(s) {
    if (!s.path) {
      s.path = transcriptPath(s.sessionId, { root });
      if (!s.path) return;
      s.tail = new Tail(s.path);
    }
    let fresh = [];
    s.tail.each((line) => {
      fresh.push(...ingest(s, line));
      if (fresh.length > MAX_ENTRIES * 2) fresh = fresh.slice(-MAX_ENTRIES);
    });
    if (fresh.length > MAX_ENTRIES) fresh = fresh.slice(-MAX_ENTRIES);
    if (!fresh.length) return;
    s.entries.push(...fresh);
    if (s.entries.length > MAX_ENTRIES) s.entries.splice(0, s.entries.length - MAX_ENTRIES);
    hub.emit('entries', { sessionId: s.sessionId, entries: fresh, meta: metaOf(s) });
  }

  function readReading(s) {
    const reading = readingDir && s.pane ? readJson(join(readingDir, `${s.pane}.json`)) : null;
    const key = JSON.stringify(reading);
    if (key === s.readingKey) return;
    s.readingKey = key;
    s.reading = reading;
    hub.emit('reading', { sessionId: s.sessionId, pane: s.pane, reading });
  }

  const spaceOf = (agent) => {
    const id = agent.workspace_id ?? String(agent.pane_id ?? '').split(':')[0];
    const w = (hub.snapshot?.workspaces ?? []).find((x) => x.workspace_id === id);
    return w ? { id, label: w.label, number: w.number } : null;
  };

  // Every herdr workspace, empty ones included: a space exists before a session is in it.
  const spacesOf = (snapshot) => (snapshot?.workspaces ?? []).map((w) => ({ id: w.workspace_id, label: w.label, number: w.number, paneCount: w.pane_count ?? 0 }));

  function rows() {
    const live = [...sessions.values()].filter((s) => s.agent);
    const list = live.map((s) =>
      rowOf(s.agent, {
        weighted: (todayOf(s), s.today.totals().weighted),
        contextFill: s.usage.contextFill(),
        lastActivityAt: s.lastActivityAt,
        hasHumanPrompt: s.hasHumanPrompt,
        hasPendingQuestion: Boolean(s.pendingQuestionId),
        keepAlive: keepAlive[s.sessionId] === true,
        isRemoteReachable: s.isRemoteReachable,
        workspace: spaceOf(s.agent),
        transcriptTitle: transcriptFacts(s.path).title ?? null,
        customTitle: transcriptFacts(s.path).customTitle ?? null,
        tabLabel: (hub.snapshot?.tabs ?? []).find((t) => t.tab_id === s.agent.tab_id)?.label ?? null,
        clearedFrom: s.clearedFrom,
      }),
    );
    const ttlOf = (id) => sessions.get(id)?.usage.ttl() ?? null;
    const contextOf = (id) => sessions.get(id)?.usage.contextTokens() ?? 0;
    const liveIds = liveTaskIds();
    const withSubject = list.map((r) => {
      const s = sessions.get(r.sessionId);
      const branch = s?.branch ?? null;
      const subagents = s?.path ? recentSubagents(s.path) : [];
      const tasks = s?.tasks ? tasksNow(s.tasks, { liveIds, isAgentRunning: (id) => subagents.find((a) => a.id === id)?.isRunning ?? null }).slice(0, 12) : [];
      const listed = withWaitedAgents(r.status, tasks, subagents);
      const family = familyOf(r.sessionId);
      return { ...r, isFamilyShare: family.length > 0, ...(() => { const share = s ? limitShareOf(s, family) : null; return { fiveHourShare: share?.fiveHour?.percent ?? null, fiveHourTokens: share?.fiveHour?.mine ?? null, sevenDayShare: share?.sevenDay?.percent ?? null, sevenDayTokens: share?.sevenDay?.mine ?? null }; })(), subagents, tasks: listed, inactiveAddons: inactiveAddonsOf(r.sessionId), running: runningOf({ status: r.status, tasks, foreground: s?.tasks?.foreground ?? null, subagents }), waitingOn: waitingOnOf(r.status, tasks, subagents), subject: subjectOf({ todo: s?.todo, ticket: ticketOf(branch), branch, repo: basename(r.cwd ?? ''), title: r.title }) };
    });
    const counts = withSubject.reduce((m, r) => m.set(r.subject.key, (m.get(r.subject.key) ?? 0) + 1), new Map());
    const decorated = decorate(withSubject.map((r) => ({ ...r, sameSubjectCount: counts.get(r.subject.key) })), ttlOf, contextOf);
    return { ...orderRows(decorated), total: dayTotal(decorated), herdrUp, spaces: spacesOf(hub.snapshot), held: heldOf(hub.snapshot) };
  }

  // Which tasks' processes are alive, looked up at most every 3 s and only while a session has one.
  let liveIdsAt = 0;
  let liveIdsCache = null;
  function liveTaskIds() {
    const isAnyRunning = [...sessions.values()].some((s) => s.tasks && [...s.tasks.byId.values()].some((t) => t.state === 'running' && t.kind !== 'agent'));
    if (!isAnyRunning) return null;
    if (!liveIdsAt || Date.now() - liveIdsAt > 3000) {
      const live = liveTasks();
      liveIdsCache = live ? new Set(live.map((t) => t.task)) : null;
      liveIdsAt = Date.now();
    }
    return liveIdsCache;
  }

  function announceCleared(liveIds) {
    for (const s of sessions.values()) {
      if (!s.agent || s.isClearAnnounced || !s.clearedFrom.length) continue;
      s.isClearAnnounced = true;
      const from = s.clearedFrom.filter((id) => !liveIds.has(id));
      if (from.length) hub.emit('cleared', { from, to: s.sessionId });
    }
  }

  function emitRowsIfChanged(value = rows()) {
    const key = JSON.stringify(value);
    if (key === lastRowsKey) return;
    lastRowsKey = key;
    hub.emit('rows', value);
  }

  async function poll() {
    let snapshot;
    try {
      snapshot = await herdr.snapshot();
      herdrUp = true;
    } catch (err) {
      if (err.code !== 'unavailable' && err.code !== 'timeout') throw err;
      herdrUp = false;
      onHerdrDown();
      emitRowsIfChanged();
      return false;
    }
    const liveIds = new Set();
    for (const agent of snapshot.agents) {
      const sessionId = agent.agent === 'claude' ? agent.agent_session?.value : null;
      if (!sessionId) continue;
      liveIds.add(sessionId);
      if (!sessions.has(sessionId)) { spentByGone.delete(sessionId); sessions.set(sessionId, newSession(sessionId)); onNewSession(sessionId); }
      const s = sessions.get(sessionId);
      s.agent = agent;
      s.pane = agent.pane_id;
    }
    for (const s of sessions.values()) {
      if (!liveIds.has(s.sessionId)) {
        s.agent = null;
        s.goneAt ??= now();
        if (now() - s.goneAt > GONE_KEPT_MS) { spentByGone.set(s.sessionId, s.usage); sessions.delete(s.sessionId); }
      } else s.goneAt = null;
      if (s.agent) {
        readSession(s);
        readReading(s);
      }
    }
    hub.snapshot = snapshot;
    announceCleared(liveIds);
    const value = rows();
    emitRowsIfChanged(value);
    hub.emit('polled', value);
    return true;
  }

  async function loop() {
    let isUp = false;
    try {
      isUp = await poll();
    } catch (err) {
      hub.emit('error-note', err);
    }
    timer = setTimeout(loop, isUp ? pollMs : RETRY_MS);
  }

  hub.poll = poll;
  hub.rows = rows;
  hub.held = () => heldOf(hub.snapshot);
  hub.launchesOf = (sessionId) => sessions.get(sessionId)?.launchTracker.launches ?? [];
  hub.bornAt = (sessionId) => sessions.get(sessionId)?.bornAt ?? null;
  hub.start = () => {
    if (!timer) loop();
  };
  hub.stop = () => {
    clearTimeout(timer);
    timer = null;
  };
  hub.sessionByPane = (pane) => [...sessions.values()].find((s) => s.pane === pane && s.agent) ?? null;
  // Everything about a session but its entries: sent again with each batch of new entries, so the
  // stats and the addons follow the session live.
  // This session's part of each rate-limit window: what it spent since the window opened, over what
  // every session Claudar sees spent in it. Sessions outside herdr are not counted.
  const WINDOWS = { fiveHour: 5 * 3_600_000, sevenDay: 7 * 24 * 3_600_000 };
  // The limit's percent arrives only when a status line runs, while the tokens move every second:
  // dividing one by the other live made every share jump. The percent-per-token rate is fixed at
  // each reading, from the tokens spent up to that reading, so an idle session's share stays put.
  const rates = new Map();
  // Readings are kept as (time, percent); the tokens up to each are summed again every 10 s, so a
  // rate taken before every session was loaded corrects itself instead of staying wrong all window.
  const RATE_REFRESH_MS = 10_000;
  const rateOf = (key, window, start, at) => {
    const known = rates.get(key)?.resetsAt === window.resetsAt ? rates.get(key) : { resetsAt: window.resetsAt, readings: [] };
    const atMs = at ? at * 1000 : Date.now();
    const isNewReading = !known.readings.some(([t, p]) => t === atMs && p === window.percent);
    if (!isNewReading && known.rate != null && Date.now() - known.computedAt < RATE_REFRESH_MS) return known.rate;
    const readings = isNewReading ? [...known.readings, [atMs, window.percent]].slice(-60) : known.readings;
    const totalBetween = (from, to) => [...[...sessions.values()].map((s) => s.usage), ...spentByGone.values()].reduce((n, usage) => n + usage.spentBetween(from, to), 0);
    const rate = fittedRate(readings.map(([t, p]) => [totalBetween(start, t), p])) ?? known.rate ?? 0;
    rates.set(key, { resetsAt: window.resetsAt, readings, rate, computedAt: Date.now() });
    return rate;
  };
  // Read once for all the sessions of a poll: it opens every status file.
  let status = { at: -Infinity };
  const recentLimits = () => {
    if (Date.now() - status.at > 500) status = { at: Date.now(), limits: readStatus().limits };
    return status.limits;
  };
  function usageOf(sessionId) {
    const known = sessions.get(sessionId)?.usage ?? spentByGone.get(sessionId);
    if (known) return known;
    const path = transcriptPath(sessionId, { root });
    if (!path) return null;
    const usage = createUsageTracker();
    const filter = createPingFilter();
    new Tail(path).each((line) => { if (filter.accept(line)) usage.push(line); });
    // In the rate's total too, or a restart would count it in the share only.
    spentByGone.set(sessionId, usage);
    for (const known of rates.values()) known.computedAt = 0;
    return usage;
  }
  hub.spentSince = (sessionId, start) => usageOf(sessionId)?.spentSince(start) ?? 0;
  const limitShareOf = (s, family = []) => {
    const limits = recentLimits();
    return Object.fromEntries(Object.entries(WINDOWS).flatMap(([key, length]) => {
      const window = limits?.[key];
      if (!window?.resetsAt || window.percent == null) return [];
      const start = window.resetsAt * 1000 - length;
      const mine = family.reduce((n, id) => n + hub.spentSince(id, start), s.usage.spentSince(start));
      const rate = rateOf(key, window, start, limits.at);
      return [[key, { mine, rate, percent: Math.min(window.percent, mine * rate) }]];
    }));
  };
  // A running subagent's transcript changes every second; its digest is redone at most every 5 s.
  const subagentsThrottled = (s) => {
    if (!s.path) return [];
    if (!s.subagentsAt || Date.now() - s.subagentsAt >= 5000) {
      s.subagents = subagentDigests(s.path);
      s.subagentsAt = Date.now();
    }
    return s.subagents;
  };
  const metaOf = (s) => ({
    limitShare: limitShareOf(s),
    clearedFrom: s.clearedFrom,
    usage: { ...s.usage.totals(), today: (todayOf(s), s.today.totals()), contextTokens: s.usage.contextTokens(), baseContext: s.usage.baseContext(), floorAfterCompact: s.usage.floorAfterCompact(), contextFill: s.usage.contextFill(), contextReport: s.usage.contextReport(), ttl: s.usage.ttl(), model: s.usage.model(), biggest: s.usage.biggest(10), byDay: s.usage.byDay(), turnOutput: s.usage.turnOutput(), pings: s.filter.pings() },
    rules: s.rules,
    skills: s.skills.map((k) => ({ ...k, home: skillHome(k.name, k.cwd ?? s.agent?.cwd ?? '') })),
    subagents: subagentsThrottled(s),
  });
  // The share of the limits one session took, for a session that may be closed.
  hub.shareOf = (sessionId) => {
    const usage = usageOf(sessionId);
    const share = usage ? limitShareOf({ usage }) : {};
    return { fiveHourShare: share.fiveHour?.percent ?? null, sevenDayShare: share.sevenDay?.percent ?? null };
  };
  hub.session = (sessionId) => {
    const s = sessions.get(sessionId);
    if (!s) return null;
    return { sessionId, pane: s.pane, entries: s.entries, ...metaOf(s), reading: s.reading, path: s.path, cwd: s.agent?.cwd ?? null };
  };
  // Read from the file on each call: the cleared session is not live and nothing of it is announced.
  // A session that is not followed any more, read whole from its transcript.
  hub.pathOf = (sessionId) => (/^[0-9a-f-]{36}$/.test(sessionId) ? transcriptPath(sessionId, { root }) : null);
  hub.transcriptOf = (sessionId) => {
    const path = hub.pathOf(sessionId);
    return path ? { sessionId, entries: entriesAt(path) } : null;
  };
  function entriesAt(path) {
    const filter = createPingFilter();
    let entries = [];
    new Tail(path).each((line) => {
      if (filter.accept(line)) entries.push(...entriesOf(line));
      if (entries.length > MAX_ENTRIES * 2) entries = entries.slice(-MAX_ENTRIES);
    });
    return entries.slice(-MAX_ENTRIES);
  }
  hub.previousOf = (sessionId) => {
    const previousId = sessions.get(sessionId)?.clearedFrom.at(-1);
    const path = previousId ? transcriptPath(previousId, { root }) : null;
    return path ? { sessionId: previousId, entries: entriesAt(path) } : null;
  };
  hub.tasksHistory = (sessionId) => {
    const s = sessions.get(sessionId);
    if (!s?.tasks) return [];
    const subagents = s.path ? recentSubagents(s.path) : [];
    return tasksNow(s.tasks, { liveIds: liveTaskIds(), isAgentRunning: (id) => subagents.find((a) => a.id === id)?.isRunning ?? null, recentMs: Infinity });
  };
  hub.setKeepAlive = (sessionId, isOn) => {
    if (isOn) keepAlive[sessionId] = true;
    else delete keepAlive[sessionId];
    emitRowsIfChanged();
  };
  hub.ttlOf = (id) => sessions.get(id)?.usage.ttl() ?? null;
  hub.baseOf = (id) => { const u = sessions.get(id)?.usage; return u ? { base: u.baseContext(), floor: u.floorAfterCompact() } : null; };
  hub.liveSessionIds = () => [...sessions.values()].filter((s) => s.agent).map((s) => s.sessionId);
  return hub;
}

// Whatever a resting session is shown waiting for is in its task list, or the Tasks tab opens empty.
export function withWaitedAgents(status, tasks, subagents) {
  if (!['idle', 'done'].includes(status)) return tasks;
  const waited = subagents.filter((a) => a.isRunning && !tasks.some((t) => t.id === a.id && t.state === 'running'));
  if (!waited.length) return tasks;
  return [...waited.map((a) => ({ id: a.id, kind: 'agent', description: a.description, agentType: a.agentType, state: 'running', startedAt: null, endedAt: null })), ...tasks.filter((t) => !waited.some((a) => a.id === t.id))];
}

// A session at rest with work still out: what it waits for, so Claudar shows it waiting.
export function waitingOnOf(status, tasks, subagents) {
  if (!['idle', 'done'].includes(status)) return [];
  const running = tasks.filter((t) => t.state === 'running');
  const agents = subagents.filter((a) => a.isRunning && !running.some((t) => t.id === a.id));
  return [...running.map((t) => ({ kind: t.kind, id: t.id, description: t.description })), ...agents.map((a) => ({ kind: 'agent', id: a.id, description: a.description }))];
}
