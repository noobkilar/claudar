// Turns the activity lines (bin/record.mjs writes them) into lanes of blocks, one lane per session.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dayBounds, isoSeconds, nextDay, previousDay } from './days.mjs';

// A pause longer than this is someone away from the keyboard, not someone thinking.
const IDLE_MS = 15 * 60 * 1000;

// A feature's root branch carries the feature's ticket while its stories are worked on it: there,
// the ticket the session last touched names the work better than the branch does.
const FEATURE_ROOT = /^features\/[^/]+\/[A-Z][A-Z0-9]+-\d+-root$/;

function readFile(path) {
  if (!existsSync(path)) return [];
  const lines = [];
  for (const raw of readFileSync(path, 'utf8').split('\n')) {
    if (!raw.trim()) continue;
    try {
      lines.push(JSON.parse(raw));
    } catch {}
  }
  return lines;
}

// The neighbouring days' files are read too: a session that crossed midnight logged its other half
// there, and the gap that spans midnight needs both of its ends.
export function readActivity(dir, day) {
  return [previousDay(day), day, nextDay(day)].flatMap((d) => readFile(join(dir, `${d}.jsonl`)));
}

export function hasActivity(dir, day) {
  return existsSync(join(dir, `${day}.jsonl`));
}

// A key typed in a prompt is only a guess ("AGPL-3" is a licence): it counts when its project already
// shows on a branch or in a commit or a Jira call of the same logs.
export function dropUnknownPromptHints(lines) {
  const projects = new Set();
  for (const l of lines) {
    if (l.ticket) projects.add(l.ticket.split('-')[0]);
    if (l.hint && l.via !== 'prompt') projects.add(l.hint.split('-')[0]);
  }
  return lines.map((l) => (l.hint && l.via === 'prompt' && !projects.has(l.hint.split('-')[0]) ? { ...l, hint: undefined } : l));
}

function creditedGaps(events) {
  const hints = events.filter((e) => e.hint);
  let latestHint = hints[0]?.hint ?? null;
  const gaps = [];
  for (let i = 1; i < events.length; i++) {
    if (events[i - 1].hint) latestHint = events[i - 1].hint;
    const start = Date.parse(events[i - 1].at);
    const end = Date.parse(events[i].at);
    if (end - start <= 0 || end - start > IDLE_MS) continue;
    const prev = events[i - 1];
    const onRoot = FEATURE_ROOT.test(prev.branch ?? '');
    const fromBranch = onRoot ? (latestHint ? null : prev.ticket) : prev.ticket;
    const ticket = fromBranch ?? latestHint ?? null;
    const ticketSource = ticket === null ? null : fromBranch ? 'branch' : 'hint';
    gaps.push({ start, end, ticket, ticketSource, repo: prev.repo, branch: prev.branch });
  }
  return gaps;
}

export function toLanes(lines, day, timeZone) {
  lines = dropUnknownPromptHints(lines);
  const [dayStart, dayEnd] = dayBounds(day, timeZone);
  const sessions = new Map();
  for (const line of lines) {
    if (!line.session || !line.at) continue;
    if (!sessions.has(line.session)) sessions.set(line.session, []);
    sessions.get(line.session).push(line);
  }
  const lanes = [];
  for (const [session, events] of sessions) {
    events.sort((a, b) => (a.at < b.at ? -1 : 1));
    const blocks = [];
    for (const gap of creditedGaps(events)) {
      const start = Math.max(gap.start, dayStart);
      const end = Math.min(gap.end, dayEnd);
      if (end <= start) continue;
      const last = blocks.at(-1);
      if (last && last.endMs === start && last.ticket === gap.ticket) {
        last.endMs = end;
        last.activeMs += end - start;
        continue;
      }
      blocks.push({ session, startMs: start, endMs: end, activeMs: end - start, repo: gap.repo, branch: gap.branch, ticket: gap.ticket, ticketSource: gap.ticketSource });
    }
    if (!blocks.length) continue;
    lanes.push({
      session,
      repo: blocks[0].repo,
      blocks: blocks.map(({ session: s, startMs, endMs, ...rest }) => {
        const start = isoSeconds(startMs);
        return { id: `${s}~${start}`, start, end: isoSeconds(endMs), activeMinutes: Math.round(rest.activeMs / 60000), ...rest };
      }),
    });
  }
  return lanes.sort((a, b) => (a.blocks[0].start < b.blocks[0].start ? -1 : 1));
}
