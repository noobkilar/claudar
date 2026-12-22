// ~/.local/state/claudar/journal: the rebuildable day models, the Jira statuses the skill fetched, and the
// developer's answers. Answers are append-only so the board and the CLI can both write without a lock.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function journalDir() {
  const dir = process.env.CLAUDAR_JOURNAL_DIR || join(homedir(), '.local', 'state', 'claudar', 'journal');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

function replaceJson(path, value) {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, path);
}

export function readDay(day) {
  return readJson(join(journalDir(), `${day}.json`), null);
}

export function writeDay(model) {
  replaceJson(join(journalDir(), `${model.day}.json`), model);
}

// The day's calendar as the skill fetched it through the Google Calendar connector: the board's
// server cannot reach the connector, so it reads this copy.
export function readCalendar(day) {
  return readJson(join(journalDir(), 'calendar', `${day}.json`), []);
}

export function writeCalendar(day, events) {
  mkdirSync(join(journalDir(), 'calendar'), { recursive: true });
  replaceJson(join(journalDir(), 'calendar', `${day}.json`), events);
}

// Ticket titles looked up for the search's suggestions: { KEY: title, or null when Jira has none }.
export function readTitles() {
  return readJson(join(journalDir(), 'titles.json'), {});
}

export function writeTitles(titles) {
  replaceJson(join(journalDir(), 'titles.json'), { ...readTitles(), ...titles });
}

export function readStatuses() {
  return readJson(join(journalDir(), 'statuses.json'), {});
}

export function writeStatus(ticket, entry) {
  const statuses = readStatuses();
  statuses[ticket] = entry;
  replaceJson(join(journalDir(), 'statuses.json'), statuses);
}

// Accepts the connector's getJiraIssue response, wrapped or not.
export function statusEntryFromJira(response) {
  const issue = response?.issues?.nodes?.[0] ?? response;
  const transitions = (issue?.changelog?.histories ?? [])
    .flatMap((h) => (h.items ?? []).filter((i) => i.field === 'status').map((i) => ({ from: i.fromString, to: i.toString, at: new Date(h.created).toISOString() })))
    .sort((a, b) => (a.at < b.at ? -1 : 1));
  const fields = issue?.fields ?? {};
  return { title: fields.summary ?? null, assignee: fields.assignee?.displayName ?? null, transitions, current: fields.status?.name ?? null, fetchedAt: new Date().toISOString() };
}

export function appendAnswer({ day, target, kind, value = null }) {
  const line = JSON.stringify({ at: new Date().toISOString(), day, target, kind, value });
  appendFileSync(join(journalDir(), 'answers.jsonl'), `${line}\n`);
}

// The latest answer per target, for one day or for all of them.
export function readAnswers(day) {
  const path = join(journalDir(), 'answers.jsonl');
  if (!existsSync(path)) return [];
  const latest = new Map();
  for (const raw of readFileSync(path, 'utf8').split('\n')) {
    if (!raw.trim()) continue;
    try {
      const answer = JSON.parse(raw);
      if (!day || answer.day === day) latest.set(answer.target, answer);
    } catch {}
  }
  return [...latest.values()];
}

export function appendReport(report) {
  appendFileSync(join(journalDir(), 'reports.jsonl'), `${JSON.stringify({ ...report, at: new Date().toISOString() })}\n`);
}

export function readReports() {
  const path = join(journalDir(), 'reports.jsonl');
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((raw) => raw.trim())
    .flatMap((raw) => {
      try {
        return [JSON.parse(raw)];
      } catch {
        return [];
      }
    })
    .reverse();
}
