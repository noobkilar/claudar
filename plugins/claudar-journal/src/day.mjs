// The day model: lanes of blocks enriched with commits, skills, Jira status and the developer's
// answers, the holes between them, and the totals. Pure: every input is passed in.
import { pairMeetings } from './meetings.mjs';
import { basename } from 'node:path';
import { dayBounds, isoSeconds, localHHMM, localInstant } from './days.mjs';

const HOLE_MS = 30 * 60 * 1000;
// Between the git command a transcript records and the commit's own timestamp.
const COMMIT_LAG_MS = 2 * 60 * 1000;

function statusAt(entry, endIso) {
  if (!entry) return null;
  if (!entry.transitions?.length) return entry.current ? { name: entry.current, at: null, approximate: true } : null;
  const passed = entry.transitions.filter((t) => t.at <= endIso);
  if (!passed.length) return { name: entry.transitions[0].from, at: null, approximate: false };
  const last = passed.at(-1);
  return { name: last.to, at: last.at, approximate: false };
}

export function blockAnswer(answers, session, block) {
  const start = Date.parse(block.start);
  const end = Date.parse(block.end);
  return answers.findLast((a) => {
    if (a.kind !== 'ticket' || !a.target.startsWith(`block:${session}~`)) return false;
    const at = Date.parse(a.target.slice(`block:${session}~`.length));
    return at >= start && at < end;
  });
}

function ticketsByTime(blocks) {
  const ms = new Map();
  for (const b of blocks) if (b.ticket) ms.set(b.ticket, (ms.get(b.ticket) ?? 0) + b.activeMs);
  return [...ms].sort((a, b) => b[1] - a[1]).map(([ticket]) => ticket);
}

function reposByTime(blocks, ignore) {
  const ms = new Map();
  for (const b of blocks) if (b.repo && !ignore.includes(b.repo)) ms.set(b.repo, (ms.get(b.repo) ?? 0) + b.activeMs);
  return [...ms].sort((a, b) => b[1] - a[1]).map(([repo]) => repo);
}

function sourceLanes(events) {
  const bySource = new Map();
  for (const e of events) {
    const blocks = bySource.get(e.source) ?? [];
    blocks.push({ id: `${e.source}~${e.at}`, start: e.at, end: e.end, title: e.title, detail: e.detail, ticket: e.ticket ?? null, activeMinutes: Math.round((Date.parse(e.end) - Date.parse(e.at)) / 60000), ...(e.note ? { note: e.note, planned: e.planned } : {}) });
    bySource.set(e.source, blocks);
  }
  return [...bySource].map(([source, blocks]) => ({ source, blocks: blocks.sort((a, b) => (a.start < b.start ? -1 : 1)) }));
}

function within(events = [], block) {
  const start = Date.parse(block.start);
  const end = Date.parse(block.end);
  return events.filter((e) => Date.parse(e.at) >= start && Date.parse(e.at) <= end);
}

function activeIntervals(lanes) {
  const spans = lanes.flatMap((l) => l.blocks.map((b) => [Date.parse(b.start), Date.parse(b.end)])).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [s, e] of spans) {
    const last = merged.at(-1);
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

function suggestionFor(day, start, end, answers, timeZone) {
  const from = localHHMM(start, timeZone);
  const to = localHHMM(end, timeZone);
  const counts = new Map();
  for (const a of answers) {
    if (a.kind !== 'label' || a.day === day || !a.target.startsWith('hole:')) continue;
    const hhmm = a.target.split('~')[1];
    if (hhmm >= from && hhmm <= to) counts.set(a.value, (counts.get(a.value) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

function spanOn(day, { start, end }, timeZone) {
  return { start: isoSeconds(localInstant(day, start, timeZone)), end: isoSeconds(localInstant(day, end, timeZone)) };
}

// Work time minus what was attended and minus lunch: the stretches of 30 minutes or more are holes.
function workHoles(day, attended, answers, timeZone, workHours, lunch) {
  const work = spanOn(day, workHours, timeZone);
  let free = [[Date.parse(work.start), Date.parse(work.end)]];
  const taken = [...attended];
  if (lunch) {
    const l = spanOn(day, lunch, timeZone);
    taken.push([Date.parse(l.start), Date.parse(l.end)]);
  }
  for (const [s, e] of taken) free = free.flatMap(([fs, fe]) => (e <= fs || s >= fe ? [[fs, fe]] : [[fs, Math.max(fs, s)], [Math.min(fe, e), fe]]).filter(([a, b]) => b > a));
  return free.filter(([s, e]) => e - s >= HOLE_MS).map(([s, e]) => holeOf(day, s, e, answers, timeZone));
}

function outsideMinutes(lanes, day, workHours, timeZone) {
  const work = spanOn(day, workHours, timeZone);
  const [ws, we] = [Date.parse(work.start), Date.parse(work.end)];
  let ms = 0;
  for (const lane of lanes.filter((l) => !l.automated)) {
    for (const b of lane.blocks) {
      const [s, e] = [Date.parse(b.start), Date.parse(b.end)];
      ms += e - s - Math.max(0, Math.min(e, we) - Math.max(s, ws));
    }
  }
  return Math.round(ms / 60000);
}

function holeOf(day, start, end, answers, timeZone) {
  const id = `${day}~${localHHMM(start, timeZone)}`;
  const own = answers.findLast((a) => a.day === day && a.target === `hole:${id}`);
  return { id, start: isoSeconds(start), end: isoSeconds(end), answer: own ? { kind: own.kind, value: own.value } : null, suggestion: suggestionFor(day, start, end, answers, timeZone) };
}

function holesOf(day, intervals, answers, timeZone) {
  const holes = [];
  for (let i = 1; i < intervals.length; i++) {
    const start = intervals[i - 1][1];
    const end = intervals[i][0];
    if (end - start < HOLE_MS) continue;
    const id = `${day}~${localHHMM(start, timeZone)}`;
    const own = answers.findLast((a) => a.day === day && a.target === `hole:${id}`);
    holes.push({
      id,
      start: isoSeconds(start),
      end: isoSeconds(end),
      answer: own ? { kind: own.kind, value: own.value } : null,
      suggestion: suggestionFor(day, start, end, answers, timeZone),
    });
  }
  return holes;
}

// Everything the day holds about each ticket: what Jira says of it, the time and sessions spent on it,
// its commits, and the status changes that happened during the day.
function ticketsOf(lanes, statuses, [dayStart, dayEnd]) {
  const tickets = {};
  for (const lane of lanes) {
    for (const b of lane.blocks) {
      if (!b.ticket) continue;
      const entry = statuses[b.ticket] ?? {};
      const t = (tickets[b.ticket] ??= { ticket: b.ticket, title: entry.title ?? null, assignee: entry.assignee ?? null, current: entry.current ?? null, url: entry.url ?? null, ms: 0, sessions: new Map(), commits: [], prompts: [], files: new Set(), first: b.start, last: b.end });
      t.ms += b.activeMs;
      const s = t.sessions.get(lane.session) ?? { session: lane.session, title: lane.title, ms: 0 };
      s.ms += b.activeMs;
      t.sessions.set(lane.session, s);
      t.commits.push(...b.commits);
      t.prompts.push(...b.prompts.map((p) => ({ ...p, session: lane.session })));
      b.files.forEach((f) => t.files.add(f));
      if (b.start < t.first) t.first = b.start;
      if (b.end > t.last) t.last = b.end;
    }
  }
  for (const t of Object.values(tickets)) {
    t.transitionsToday = (statuses[t.ticket]?.transitions ?? []).filter((x) => Date.parse(x.at) >= dayStart && Date.parse(x.at) < dayEnd);
    t.activeMinutes = Math.round(t.ms / 60000);
    t.prompts.sort((a, b) => (a.at < b.at ? -1 : 1));
    t.files = [...t.files];
    t.sessions = [...t.sessions.values()].map((s) => ({ session: s.session, title: s.title, activeMinutes: Math.round(s.ms / 60000) }));
    delete t.ms;
  }
  return tickets;
}

export function buildDay({ day, lanes, digests, commits, plans, statuses, answers, timeZone, ignoreRepos = [], events = [], sourceErrors = [], workHours = null, lunch = null }) {
  const dayAnswers = answers.filter((a) => a.day === day);
  const attached = new Set();
  const enriched = lanes.map((lane) => ({
    ...lane,
    title: digests[lane.session]?.title ?? null,
    // A session run with no interface (claude -p from a tool or a hook) writes no title, and often
    // no transcript at all.
    automated: lane.session in digests && !digests[lane.session].title,
    firstPrompt: digests[lane.session]?.prompts?.[0]?.text ?? null,
    blocks: lane.blocks.map((block) => {
      const answer = blockAnswer(dayAnswers, lane.session, block);
      const ticket = answer ? answer.value : block.ticket;
      const ranHere = digests[lane.session]?.commits ?? [];
      const blockCommits = commits.filter((c) => {
        if (attached.has(c) || basename(c.repo) !== block.repo) return false;
        const at = Date.parse(c.at);
        if (at < Date.parse(block.start) || at > Date.parse(block.end) + COMMIT_LAG_MS) return false;
        // Parallel sessions share a repo: a commit belongs to the session whose transcript ran it.
        const ran = ranHere.some((r) => at >= Date.parse(r.at) && at - Date.parse(r.at) <= COMMIT_LAG_MS);
        if (ran) attached.add(c);
        return ran;
      });
      return {
        ...block,
        ticket,
        ticketSource: answer ? 'answer' : block.ticketSource,
        status: ticket ? statusAt(statuses[ticket], block.end) : null,
        commits: blockCommits.map((c) => ({ sha: c.sha, subject: c.subject, merged: c.isMerge, repo: c.repo })),
        skills: digests[lane.session]?.skills ?? [],
        prompts: within(digests[lane.session]?.prompts, block),
        files: [...new Set(within(digests[lane.session]?.edits, block).map((e) => e.file))],
      };
    }),
  }));

  const totals = new Map();
  for (const lane of enriched) {
    for (const b of lane.blocks) {
      const t = totals.get(b.ticket) ?? { ticket: b.ticket, ms: 0, sessions: new Set() };
      t.ms += b.activeMs;
      t.sessions.add(lane.session);
      totals.set(b.ticket, t);
    }
  }

  for (const lane of enriched) {
    lane.tickets = ticketsByTime(lane.blocks);
    lane.repos = reposByTime(lane.blocks, ignoreRepos);
    // Logged from outside any repo: the directories the transcript worked in say where it went.
    if (!lane.repos.length) lane.repos = [...new Set((digests[lane.session]?.cwds ?? []).map((c) => basename(c) || '/').filter((r) => !ignoreRepos.includes(r)))];
  }
  const tickets = ticketsOf(enriched, statuses, dayBounds(day, timeZone));

  const intervals = activeIntervals(enriched);
  // A hole is time the developer was away: a session that ran on its own does not fill one.
  const sources = sourceLanes(pairMeetings(events));
  // A meeting from a source is attended time too: it fills the hole it covers.
  const attended = activeIntervals([...enriched.filter((l) => !l.automated), ...sources]);
  const fetched = Object.keys(tickets).map((t) => statuses[t]?.fetchedAt).filter(Boolean).sort();
  return {
    day,
    timeZone,
    builtAt: new Date().toISOString(),
    window: intervals.length ? { start: isoSeconds(intervals[0][0]), end: isoSeconds(intervals.at(-1)[1]) } : null,
    lanes: enriched,
    holes: workHours ? workHoles(day, attended, answers, timeZone, workHours, lunch) : holesOf(day, attended, answers, timeZone),
    workHours: workHours && spanOn(day, workHours, timeZone),
    lunch: workHours && lunch ? spanOn(day, lunch, timeZone) : null,
    outsideMinutes: workHours ? outsideMinutes(enriched, day, workHours, timeZone) : 0,
    totals: [...totals.values()].map((t) => ({ ticket: t.ticket, activeMinutes: Math.round(t.ms / 60000), sessions: t.sessions.size })).sort((a, b) => b.activeMinutes - a.activeMinutes),
    unattachedCommits: commits.filter((c) => !attached.has(c)),
    tickets,
    sources,
    sourceErrors,
    plans,
    statusesFetchedAt: fetched.at(-1) ?? null,
  };
}
