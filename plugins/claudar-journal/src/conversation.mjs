// A session's conversation over a window, for reading: the messages cctail shows (the developer's,
// Claude's replies and the thinking the TUI displays, its questions and the answers, the end of each
// turn), plus one line per tool call. Tool output is left out.
// Mirrored, per line, by ai-maintainer/cockpit/server/conversation.mjs: change one, check the other.
import { createReadStream, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';

const MAX_ENTRIES = 600;
const MAX_TEXT = 8000;
const COMMAND = /<command-name>([^<]+)<\/command-name>/;
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/;
// A prompt starting with ! runs in the session's shell; Claude Code records it in these tags.
const SHELL_IN = /<bash-input>([\s\S]*?)<\/bash-input>/;
const INTERRUPT = /^\[Request interrupted by user/;
const PASTED = /^\s*<pasted_content[^>]*>([\s\S]*?)<\/pasted_content[^>]*>\s*$/;

const clip = (text) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);

function toolSummary(input = {}) {
  const value = input.command ?? input.file_path ?? input.pattern ?? input.skill ?? input.url ?? input.query ?? input.description ?? input.prompt;
  const text = typeof value === 'string' ? value : JSON.stringify(input);
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}

const commandOf = (text) => {
  const command = COMMAND.exec(text);
  if (!command) return null;
  const args = COMMAND_ARGS.exec(text)?.[1]?.trim();
  return args ? `${command[1].trim()} ${args}` : command[1].trim();
};

const dicts = (value) => (Array.isArray(value) ? value.filter((v) => v && typeof v === 'object') : []);

// The answers are keyed by the question's full text; its short header is only in the echoed questions.
function answered(detail, at) {
  const headers = Object.fromEntries(dicts(detail.questions).map((q) => [q.question, q.header]));
  const notes = detail.annotations && typeof detail.annotations === 'object' ? detail.annotations : {};
  const answers = Object.entries(detail.answers).map(([text, choice]) => ({ header: headers[text] || text, choice: String(choice), notes: notes[text]?.notes || '' }));
  return { at, kind: 'answer', answers };
}

function userEntries(line, at) {
  // The summary a compaction starts the next context with is not something the developer wrote.
  if (line.isMeta || line.isCompactSummary) return [];
  const content = line.message?.content;
  const detail = line.toolUseResult && typeof line.toolUseResult === 'object' ? line.toolUseResult : {};
  const answer = Array.isArray(content) && content.some((c) => c.type === 'tool_result') && detail.answers && typeof detail.answers === 'object' ? [answered(detail, at)] : [];
  const texts = typeof content === 'string' ? [content] : (content ?? []).filter((c) => c.type === 'text').map((c) => c.text);
  return texts.flatMap((text) => {
    const command = commandOf(text);
    if (command) return [{ at, kind: 'command', text: command }];
    const shell = SHELL_IN.exec(text);
    if (shell) return [{ at, kind: 'command', text: `! ${shell[1].trim()}` }];
    if (INTERRUPT.test(text.trim())) return [{ at, kind: 'command', text: 'Interrompu' }];
    const pasted = PASTED.exec(text);
    if (pasted) return pasted[1].trim() ? [{ at, kind: 'prompt', text: clip(pasted[1].trim()) }] : [];
    if (!text.trim() || text.trimStart().startsWith('<')) return [];
    return [{ at, kind: 'prompt', text: clip(text) }];
  }).concat(answer);
}

// A message typed while Claude is working is stored only as this attachment, never as a user line.
function typedMidTurn(line, at) {
  const a = line.attachment;
  if (a?.type !== 'queued_command' || a.origin?.kind !== 'human') return [];
  const prompt = typeof a.prompt === 'string' ? a.prompt : dicts(a.prompt).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  return prompt.trim() ? [{ at, kind: 'prompt', text: clip(prompt) }] : [];
}

function assistantEntries(line, at) {
  return (line.message?.content ?? []).flatMap((c) => {
    if (c.type === 'text' && c.text?.trim()) return [{ at, kind: 'reply', text: clip(c.text) }];
    // The real reasoning is stored empty; a thinking block with text is a message the TUI shows.
    if (c.type === 'thinking') return c.thinking?.trim() ? [{ at, kind: 'thinking', text: clip(c.thinking) }] : [];
    if (c.type === 'tool_use' && c.name === 'AskUserQuestion') {
      return [{ at, kind: 'question', questions: dicts(c.input?.questions).map((q) => ({ header: q.header || '', text: q.question || '', options: dicts(q.options).map((o) => o.label || '') })) }];
    }
    if (c.type === 'tool_use') return [{ at, kind: 'tool', name: c.name, text: toolSummary(c.input) }];
    return [];
  });
}

function entriesOf(line, at) {
  if (line.type === 'user') return userEntries(line, at);
  if (line.type === 'assistant') return assistantEntries(line, at);
  if (line.type === 'attachment') return typedMidTurn(line, at);
  // A slash command Claude Code runs itself (/context, /model…) is a system line; its output is left out.
  if (line.type === 'system' && line.subtype === 'local_command') {
    const command = commandOf(String(line.content ?? ''));
    return command ? [{ at, kind: 'command', text: command }] : [];
  }
  if (line.type === 'system' && line.subtype === 'compact_boundary') return [{ at, kind: 'command', text: `/compact (${line.compactMetadata?.trigger === 'auto' ? 'automatique' : 'manuel'})` }];
  if (line.type === 'system' && line.subtype === 'turn_duration' && Number.isInteger(line.durationMs)) return [{ at, kind: 'turn', ms: line.durationMs }];
  return [];
}

export async function conversation(path, { from = -Infinity, to = Infinity } = {}) {
  const out = { entries: [], truncated: false };
  if (!path || !existsSync(path)) return out;
  const lines = createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity });
  for await (const raw of lines) {
    let line;
    try {
      line = JSON.parse(raw);
    } catch {
      continue;
    }
    if (line.isSidechain || !line.timestamp) continue;
    const at = Date.parse(line.timestamp);
    if (at < from || at > to) continue;
    const entries = entriesOf(line, line.timestamp);
    for (const e of entries) {
      if (out.entries.length >= MAX_ENTRIES) {
        out.truncated = true;
        lines.close();
        return out;
      }
      out.entries.push(e);
    }
  }
  return out;
}
