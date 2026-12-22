// What a session did, read from its local transcript: the metadata of the work, never its text beyond
// the last prompt's opening. Transcripts reach tens of MB, so they are streamed line by line.
import { createReadStream, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const COMMIT_OR_MERGE = /\bgit\s+(?:-C\s+\S+\s+)?(?:commit|merge)\b/;
const TICKET_KEY = /\b[A-Z][A-Z0-9]+-\d+\b/g;
const PROMPT_CHARS = 200;
const CD_THEN = /(?:^|&&|;)\s*cd\s+("[^"]+"|'[^']+'|\S+)\s*&&/;
const GIT_C = /\bgit\s+-C\s+("[^"]+"|'[^']+'|\S+)/;

function commandDir(command) {
  const m = GIT_C.exec(command) ?? CD_THEN.exec(command);
  return m ? m[1].replace(/^["']|["']$/g, '') : null;
}

export function findTranscript(projectsDir, session) {
  return findTranscripts(projectsDir, session)[0] ?? null;
}

// The session's own transcript first, then its subagents': work a subagent did is the session's work.
export function findTranscripts(projectsDir, session) {
  if (!existsSync(projectsDir)) return [];
  for (const dir of readdirSync(projectsDir)) {
    const main = join(projectsDir, dir, `${session}.jsonl`);
    if (!existsSync(main)) continue;
    const subDir = join(projectsDir, dir, session, 'subagents');
    const subs = existsSync(subDir) ? readdirSync(subDir).filter((f) => f.endsWith('.jsonl')).sort().map((f) => join(subDir, f)) : [];
    return [main, ...subs];
  }
  return [];
}

const COMMAND_NAME = /<command-name>([^<]+)<\/command-name>/;

// What the developer typed: injected skill text is isMeta, harness messages open with a tag, and a
// slash command is kept as its name.
export function promptText(line) {
  if (line.isMeta) return null;
  const content = line.message?.content;
  let text = null;
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content) && !content.some((c) => c.type === 'tool_result')) text = content.filter((c) => c.type === 'text').map((c) => c.text).join(' ');
  if (!text) return null;
  const command = COMMAND_NAME.exec(text);
  if (command) return command[1].trim();
  return text.trimStart().startsWith('<') ? null : text;
}

export async function digest(path, { from = -Infinity, to = Infinity } = {}) {
  const d = { cwd: null, cwds: [], title: null, first: null, last: null, commits: [], edited: [], skills: [], jiraKeys: [], lastPrompt: null, prompts: [], edits: [] };
  if (!path || !existsSync(path)) return d;
  const cwds = new Set();
  let named = null;
  let generated = null;
  const edited = new Set();
  const skills = new Set();
  const jiraKeys = new Set();
  const lines = createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity });
  for await (const raw of lines) {
    let line;
    try {
      line = JSON.parse(raw);
    } catch {
      continue;
    }
    d.cwd ??= line.cwd ?? null;
    if (line.cwd) cwds.add(line.cwd);
    // Title lines carry no timestamp: read them before the window. A name the developer gave wins.
    if (line.type === 'agent-name' && line.agentName) named = line.agentName;
    if (line.type === 'ai-title' && line.aiTitle) generated = line.aiTitle;
    const atMs = line.timestamp ? Date.parse(line.timestamp) : NaN;
    if (!(atMs >= from && atMs <= to)) continue;
    if (line.timestamp) {
      if (!d.first || line.timestamp < d.first) d.first = line.timestamp;
      if (!d.last || line.timestamp > d.last) d.last = line.timestamp;
    }
    const content = line.message?.content;
    if (line.type === 'user') {
      const text = promptText(line);
      if (text) {
        d.lastPrompt = text.slice(0, PROMPT_CHARS);
        d.prompts.push({ at: line.timestamp, text: d.lastPrompt });
      }
      continue;
    }
    if (line.type !== 'assistant' || !Array.isArray(content)) continue;
    for (const call of content.filter((c) => c.type === 'tool_use')) {
      const input = call.input ?? {};
      if (call.name === 'Bash' && COMMIT_OR_MERGE.test(input.command ?? '')) {
        const dir = commandDir(input.command);
        if (dir) cwds.add(dir);
        d.commits.push({ at: line.timestamp, command: input.command, dir });
      }
      else if ((call.name === 'Edit' || call.name === 'Write') && input.file_path) {
        edited.add(input.file_path);
        d.edits.push({ at: line.timestamp, file: input.file_path });
      }
      else if (call.name === 'Skill' && input.skill) skills.add(input.skill);
      else if (call.name.startsWith('mcp__') && /atlassian/i.test(call.name)) for (const key of JSON.stringify(input).match(TICKET_KEY) ?? []) jiraKeys.add(key);
    }
  }
  return { ...d, title: named ?? generated, cwds: [...cwds], edited: [...edited], skills: [...skills], jiraKeys: [...jiraKeys] };
}

export async function digestAll(paths, window) {
  const parts = await Promise.all(paths.map((p) => digest(p, window)));
  const [main = await digest(null)] = parts;
  const union = (key) => [...new Set(parts.flatMap((p) => p[key]))];
  const times = parts.flatMap((p) => [p.first, p.last]).filter(Boolean).sort();
  return {
    ...main,
    found: paths.length > 0,
    cwd: main.cwd ?? parts.find((p) => p.cwd)?.cwd ?? null,
    cwds: union('cwds'),
    first: times[0] ?? null,
    last: times.at(-1) ?? null,
    commits: parts.flatMap((p) => p.commits).sort((a, b) => (a.at < b.at ? -1 : 1)),
    // A subagent's prompts are the session's instructions to it, not the developer's: only the main transcript's.
    prompts: main.prompts,
    edits: parts.flatMap((p) => p.edits).sort((a, b) => (a.at < b.at ? -1 : 1)),
    edited: union('edited'),
    skills: union('skills'),
    jiraKeys: union('jiraKeys'),
  };
}
