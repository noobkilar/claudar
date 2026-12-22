import { basename } from 'node:path';
import { isDefaultName } from './names.mjs';

// What needs the developer first: a session waiting on them, then one that finished, then those at work, then idle ones.
const STATUS_ORDER = ['blocked', 'done', 'working', 'idle', 'unknown'];

export function rowOf(agent, facts) {
  // A name the developer gave (/rename) stays; otherwise the name follows Claude Code's title for the context.
  // The pane id names nothing the developer recognises: what the session is about comes first, then where it runs.
  const contextTitle = [
    isDefaultName(agent.terminal_title_stripped, agent.cwd) ? null : agent.terminal_title_stripped,
    facts.transcriptTitle,
    basename(agent.cwd || ''),
    facts.tabLabel,
  ].find((t) => typeof t === 'string' && t.trim()) ?? 'Session sans titre';
  // A /rename wins; otherwise the title Claude Code generates from the context. A default name
  // once recorded as the session's own names nothing.
  const custom = isDefaultName(facts.customTitle, agent.cwd) ? null : facts.customTitle.trim();
  const title = custom || contextTitle;
  return {
    pane: agent.pane_id,
    sessionId: agent.agent_session?.value ?? null,
    title,
    contextTitle,
    // Every name the session goes by, each where it shows: the menu's tooltip lists them.
    names: {
      given: custom,
      terminal: isDefaultName(agent.terminal_title_stripped, agent.cwd) ? null : agent.terminal_title_stripped ?? null,
      transcript: facts.transcriptTitle?.trim() || null,
      tab: facts.tabLabel?.trim() || null,
      folder: basename(agent.cwd || '') || null,
    },
    // The name the developer gave wins over any label herdr holds: every view shows `label || title`.
    label: custom ? null : agent.label ?? null,
    cwd: agent.cwd ?? null,
    // herdr reads a multi-select question as idle, or done while unseen; an unanswered AskUserQuestion says it waits.
    status: facts.hasPendingQuestion && ['idle', 'done'].includes(agent.agent_status) ? 'blocked' : STATUS_ORDER.includes(agent.agent_status) ? agent.agent_status : 'unknown',
    weighted: facts.weighted ?? 0,
    contextFill: facts.contextFill ?? 0,
    keepAlive: facts.keepAlive === true,
    lastActivityAt: facts.lastActivityAt ?? null,
    unattended: facts.hasHumanPrompt === false,
    isRemoteReachable: facts.isRemoteReachable === true,
    isFocused: agent.focused === true,
    workspace: facts.workspace ?? null,
    clearedFrom: facts.clearedFrom ?? [],
  };
}

// Activity counts by the minute, so two sessions active together fall back to the title and do not swap places.
const minuteOf = (row) => Math.floor(Date.parse(row.lastActivityAt ?? 0) / 60000) || 0;

const byStatusThenRecentThenTitle = (a, b) =>
  STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
  || minuteOf(b) - minuteOf(a)
  || (a.title ?? '').localeCompare(b.title ?? '', 'fr', { sensitivity: 'base' })
  || String(a.sessionId ?? a.pane ?? '').localeCompare(String(b.sessionId ?? b.pane ?? ''));

export function orderRows(rows) {
  const sorted = [...rows].sort(byStatusThenRecentThenTitle);
  return { attended: sorted.filter((r) => !r.unattended), unattended: sorted.filter((r) => r.unattended) };
}

export function dayTotal(rows) {
  return rows.reduce((t, r) => ({ weighted: t.weighted + r.weighted, unattendedWeighted: t.unattendedWeighted + (r.unattended ? r.weighted : 0) }), { weighted: 0, unattendedWeighted: 0 });
}
