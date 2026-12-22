// Reads every source for one day and writes its model. The only module that touches the disk outside
// ~/.local/state/claudar/journal.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { hasActivity, readActivity, toLanes } from './activity.mjs';
import { blockAnswer, buildDay } from './day.mjs';
import { recentTickets, ticketMoments } from './find.mjs';
import { sessionsNow } from './now.mjs';
import { dayBounds, localDay } from './days.mjs';
import { commitsOfDay } from './git.mjs';
import { planProgress } from './plans.mjs';
import { readConfig } from './config.mjs';
import { readSources } from './sources.mjs';
import { journalDir, readAnswers, readCalendar, readDay, readStatuses, readTitles, writeDay, writeStatus, writeTitles } from './store.mjs';
import { jiraCredentials, jiraSettings, searchTitles } from './jira.mjs';
import { conversation } from './conversation.mjs';
import { fetchIcs, icsEvents } from './calendar-live.mjs';
import { ticketGraph } from './ticketgraph.mjs';
import { commitRequests, forgeOf } from './forge.mjs';
import { forgeKey, refreshIssues } from './issues.mjs';
import { forgeSettings } from './profile.mjs';
import { digestAll, findTranscript, findTranscripts } from './transcripts.mjs';
import { findSessionFiles, readInstalled, readLedger, summarise } from './ledger.mjs';

const PLAN_OR_SPEC = /\/docs\/superpowers\/(?:plans|specs)\/[^/]+\.md$/;

import { activityDir } from './record.mjs';

export { activityDir };
const sourcesDir = () => process.env.CLAUDAR_JOURNAL_SOURCES_DIR || join(homedir(), '.config', 'claudar', 'journal', 'sources.d');
export const projectsDir = () => process.env.CLAUDE_PROJECTS_DIR || join(homedir(), '.claude', 'projects');
export function timeZoneOf() {
  const system = Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    // TZ may hold a value Intl rejects, such as ':/etc/localtime'.
    return process.env.TZ ? new Intl.DateTimeFormat('en', { timeZone: process.env.TZ }).resolvedOptions().timeZone : system;
  } catch {
    return system;
  }
}

function email() {
  if (process.env.CLAUDAR_JOURNAL_EMAIL) return process.env.CLAUDAR_JOURNAL_EMAIL;
  try {
    return execFileSync('git', ['config', '--global', 'user.email'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

export class NoActivity extends Error {}

export function loggedDays() {
  const dir = activityDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f))
    .map((f) => f.slice(0, 10))
    .sort();
}

// `last` is the latest logged day before today: today is still being written.
export function resolveDay(spec, timeZone = timeZoneOf()) {
  const today = localDay(Date.now(), timeZone);
  if (!spec || spec === 'last') return loggedDays().filter((d) => d < today).at(-1) ?? null;
  if (spec === 'today') return today;
  if (spec === 'yesterday') return localDay(Date.now() - 86400000, timeZone);
  return /^\d{4}-\d{2}-\d{2}$/.test(spec) ? spec : null;
}

export async function buildFor(day, timeZone = timeZoneOf()) {
  if (!hasActivity(activityDir(), day)) throw new NoActivity(day);
  const [from, to] = dayBounds(day, timeZone);
  const lanes = toLanes(readActivity(activityDir(), day), day, timeZone);
  const digests = {};
  for (const lane of lanes) digests[lane.session] = await digestAll(findTranscripts(projectsDir(), lane.session), { from, to });
  const repoPaths = Object.values(digests).flatMap((d) => d.cwds);
  const docs = Object.values(digests).flatMap((d) => d.edited).filter((p) => PLAN_OR_SPEC.test(p));
  const who = email();
  const { events, errors: sourceErrors } = readSources(sourcesDir(), day);
  const { calendarIcs, language, autostart, ...config } = readConfig();
  // Live when a private iCal address is set; otherwise the copy the skill fetched through the connector.
  let agenda = readCalendar(day);
  if (calendarIcs) {
    try {
      agenda = icsEvents(await fetchIcs(calendarIcs, journalDir()), { from, to, email: who ?? '' });
    } catch (e) {
      sourceErrors.push({ source: 'agenda', message: e.message });
    }
  }
  const answers = readAnswers();
  await refreshIssues(issuesOfDay(day, lanes, digests, answers), { statuses: readStatuses(), write: writeStatus, hosts: forgeSettings() });
  const model = buildDay({
    day,
    lanes,
    digests,
    commits: who ? commitsOfDay(repoPaths, day, who, timeZone) : [],
    plans: planProgress(docs),
    statuses: readStatuses(),
    answers,
    timeZone,
    // A session launched outside any repo logs '/' or the home directory's name as its repo.
    ignoreRepos: ['/', basename(homedir()), 'scratchpad'],
    events: [...events, ...agenda.map((e) => ({ source: 'agenda', ticket: null, ...e }))],
    sourceErrors,
    ...config,
  });
  writeDay(model);
  return model;
}

// Each ticket of the day with the repositories and directories its blocks ran in.
function issuesOfDay(day, lanes, digests, answers) {
  const own = answers.filter((a) => a.day === day);
  const places = new Map();
  for (const lane of lanes) {
    for (const block of lane.blocks) {
      const ticket = blockAnswer(own, lane.session, block)?.value ?? block.ticket;
      if (ticket) places.set(ticket, [...(places.get(ticket) ?? []), { repo: block.repo, cwds: digests[lane.session]?.cwds ?? [] }]);
    }
  }
  return [...places].map(([ticket, list]) => ({ ticket, places: list }));
}

// A GH or GL issue for the search, found from the sessions that worked on it.
export async function forgeIssue(key, timeZone = timeZoneOf()) {
  const places = [];
  for (const d of (await findTicket(key, timeZone)).days) {
    for (const s of d.sessions) {
      const digest = await digestAll(findTranscripts(projectsDir(), s.session), { from: Infinity, to: -Infinity });
      places.push({ repo: s.repo, cwds: digest.cwds });
    }
  }
  await refreshIssues([{ ticket: key, places }], { statuses: readStatuses(), write: writeStatus, hosts: forgeSettings() });
  return readStatuses()[key] ?? null;
}

const LEDGER_MAX_ENTRIES = 4000;

// What each session of the day used, inside the day's bounds. Read when the Ledger view asks, not in
// buildFor: the day model stays as fast as it was, and only the view that shows it pays.
export async function ledgerFor(day, timeZone = timeZoneOf()) {
  if (!hasActivity(activityDir(), day)) throw new NoActivity(day);
  const [from, to] = dayBounds(day, timeZone);
  const lanes = toLanes(readActivity(activityDir(), day), day, timeZone);
  const titles = Object.fromEntries((readDay(day)?.lanes ?? []).map((l) => [l.session, l.title ?? null]));
  const installed = readInstalled(homedir());
  const sessions = [];
  for (const lane of lanes) {
    const files = findSessionFiles(projectsDir(), lane.session);
    // The table counts the whole day; only the folded timeline is capped.
    const read = await readLedger([files.main, ...files.subagents], { from, to, installed });
    const entries = read.entries.slice(-LEDGER_MAX_ENTRIES);
    sessions.push({
      session: lane.session,
      title: titles[lane.session] ?? null,
      repos: [...new Set(lane.blocks.map((b) => b.repo).filter(Boolean))],
      counts: read.counts,
      unrecognised: read.unrecognised,
      dropped: read.entries.length - entries.length,
      tools: summarise(read.entries),
      entries,
    });
  }
  return { day, sessions };
}

// Only the sessions seen inside the window have their transcripts read.
export async function nowFor({ windowMs, self = null, timeZone = timeZoneOf() }) {
  const now = Date.now();
  const lines = readActivity(activityDir(), localDay(now, timeZone));
  const recent = new Set(lines.filter((l) => Date.parse(l.at) >= now - windowMs).map((l) => l.session));
  const digests = {};
  for (const session of recent) digests[session] = await digestAll(findTranscripts(projectsDir(), session), { from: now - windowMs, to: now });
  return sessionsNow({ lines, digests, now, windowMs, self });
}

export const TICKET = /^[A-Za-z][A-Za-z0-9]+-\d+$/;

// Reads the activity logs only, which is cheap; a session's name comes from the day's saved model,
// or from its transcript when that day was never built.
export async function findTicket(ticket, timeZone = timeZoneOf()) {
  const days = loggedDays().map((day) => {
    const saved = readDay(day);
    const titles = Object.fromEntries((saved?.lanes ?? []).map((l) => [l.session, { title: l.title ?? null, automated: Boolean(l.automated) }]));
    return { day, lanes: toLanes(readActivity(activityDir(), day), day, timeZone), titles, saved: Boolean(saved) };
  });
  const found = ticketMoments({ ticket, days, answers: readAnswers() });
  for (const d of found.days) {
    for (const s of d.sessions) {
      if (s.title) continue;
      const digest = await digestAll(findTranscripts(projectsDir(), s.session), { from: Infinity, to: -Infinity });
      s.title = digest.title ?? null;
      s.automated ||= digest.found && !digest.title;
    }
  }
  return found;
}

export const SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The main transcript only: a subagent's turns are the session's instructions to it.
export function conversationOf(session, from, to) {
  return conversation(findTranscript(projectsDir(), session), { from, to });
}

// The tickets worked on over the last `days` days (three months by default).
// Titles come from the statuses the skill fetched, then from a cache of Jira searches; the keys
// neither knows are searched once, when a token is set.
export async function ticketsSince(days = 92, timeZone = timeZoneOf()) {
  const since = localDay(Date.now() - days * 86400000, timeZone);
  const logged = loggedDays().filter((d) => d >= since).map((day) => ({ day, lanes: toLanes(readActivity(activityDir(), day), day, timeZone) }));
  const statuses = readStatuses();
  const tickets = recentTickets(logged, statuses);
  let titles = readTitles();
  const unknown = tickets.filter((t) => !t.title && !(t.ticket in titles) && !forgeKey(t.ticket)).map((t) => t.ticket);
  const jira = unknown.length ? jiraSettings() : { site: null };
  const creds = jira.site ? jiraCredentials(process.env, jira.tokenFile) : null;
  if (creds) {
    try {
      const found = await searchTitles(unknown, { creds, site: jira.site });
      writeTitles(found);
      titles = { ...titles, ...found };
    } catch {}
  }
  return tickets.map((t) => ({ ...t, title: t.title ?? titles[t.ticket] ?? null }));
}

// A ticket's graph in each repository its commits are in: one per repository, worktrees counted once.
export async function ticketGraphs(ticket, repoPaths) {
  const seen = new Set();
  const out = [];
  const hosts = forgeSettings();
  for (const path of repoPaths) {
    let common;
    try {
      common = execFileSync('git', ['-C', path, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      out.push({ repo: basename(path), path, rows: [], width: 0, mrs: {} });
      continue;
    }
    if (seen.has(common)) continue;
    seen.add(common);
    const graph = ticketGraph(path, ticket);
    let remote = '';
    try {
      remote = execFileSync('git', ['-C', path, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {}
    const ref = forgeOf(remote, process.env, hosts);
    const project = ref?.project ?? null;
    const mrs = await commitRequests(ref, graph.rows.map((r) => r.sha), { hosts });
    out.push({ ...graph, repo: project ? project.split('/').pop() : basename(common.replace(/\/\.git$/, '')), path, project, forge: ref?.forge ?? null, mrs });
  }
  return out;
}
