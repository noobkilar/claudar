// Fills the activity log with the days before the plugin was installed, from the transcripts on disk.
// The lines are built by the hook's own activityEntry, so nothing more is kept than what it keeps.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { dayBounds, localDay } from './days.mjs';
import { activityEntry, localGit } from './record.mjs';
import { promptText } from './transcripts.mjs';

const SESSION_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;
const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.jsonl$/;

// The hook records a session from some instant on: only what is older than that is missing.
function recordedSince(activityDir) {
  const since = new Map();
  if (!existsSync(activityDir)) return since;
  for (const file of readdirSync(activityDir).filter((f) => DAY_FILE.test(f))) {
    for (const raw of readFileSync(join(activityDir, file), 'utf8').split('\n')) {
      try {
        const { session, at } = JSON.parse(raw);
        const atMs = Date.parse(at);
        if (atMs < (since.get(session) ?? Infinity)) since.set(session, atMs);
      } catch {}
    }
  }
  return since;
}

function sessionFiles(projectsDir, fromMs) {
  if (!existsSync(projectsDir)) return [];
  return readdirSync(projectsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((dir) =>
    readdirSync(join(projectsDir, dir.name)).flatMap((file) => {
      const session = SESSION_FILE.exec(file)?.[1];
      const path = join(projectsDir, dir.name, file);
      return session && statSync(path).mtimeMs >= fromMs ? [{ session, path }] : [];
    }));
}

async function eventsOf({ session, path }, repoOf) {
  const events = [];
  let turnEnd = null;
  const add = (row, input) => {
    const git = { repo: () => repoOf(row.cwd), branch: () => row.gitBranch ?? '', lastCommitMessage: () => '' };
    const entry = activityEntry({ session_id: session, ...input }, { now: new Date(row.timestamp), git });
    if (entry) events.push(entry);
  };
  const stop = () => {
    if (turnEnd) add(turnEnd, { hook_event_name: 'Stop' });
    turnEnd = null;
  };
  for await (const raw of createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity })) {
    let row;
    try {
      row = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!row.timestamp) continue;
    if (row.type === 'user') {
      const prompt = promptText(row);
      if (!prompt) continue;
      stop();
      add(row, { hook_event_name: 'UserPromptSubmit', prompt });
    } else if (row.type === 'assistant' && Array.isArray(row.message?.content)) {
      turnEnd = row;
      for (const call of row.message.content) {
        if (call.type === 'tool_use') add(row, { hook_event_name: 'PostToolUse', tool_name: call.name, tool_input: call.input });
      }
    }
  }
  stop();
  return events;
}

export async function importActivity({ projectsDir, activityDir, timeZone, days = 30, now = Date.now() }) {
  const [fromMs] = dayBounds(localDay(now - days * 86400000, timeZone), timeZone);
  const since = recordedSince(activityDir);
  const repos = new Map();
  const repoOf = (cwd = '') => {
    if (!repos.has(cwd)) repos.set(cwd, localGit(cwd || '.').repo());
    return repos.get(cwd);
  };
  const byDay = new Map();
  let sessions = 0;
  let lines = 0;
  for (const file of sessionFiles(projectsDir, fromMs)) {
    const until = since.get(file.session) ?? Infinity;
    const missing = (await eventsOf(file, repoOf)).filter((e) => Date.parse(e.at) >= fromMs && Date.parse(e.at) < until);
    if (!missing.length) continue;
    sessions++;
    lines += missing.length;
    for (const entry of missing) {
      const day = localDay(Date.parse(entry.at), timeZone);
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(entry);
    }
  }
  mkdirSync(activityDir, { recursive: true });
  for (const [day, entries] of byDay) appendFileSync(join(activityDir, `${day}.jsonl`), entries.map((e) => `${JSON.stringify(e)}\n`).join(''));
  return { sessions, lines, days: [...byDay.keys()].sort() };
}
