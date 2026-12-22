// A Claude Code transcript read line by line: what each line says, in the conversation's terms.
const MAX_TEXT = 8000;
const COMMAND = /<command-name>([^<]+)<\/command-name>/;
// A prompt starting with ! runs in the session's shell: Claude Code records the command and its output.
const SHELL_IN = /<bash-input>([\s\S]*?)<\/bash-input>/;
const SHELL_OUT = /<bash-stdout>([\s\S]*?)<\/bash-stdout>\s*(?:<bash-stderr>([\s\S]*?)<\/bash-stderr>)?/;
const OUTPUT_CHARS = 4000;
const tail = (t) => { const v = (t ?? '').replace(/\s+$/, ''); return v.length > OUTPUT_CHARS ? `…${v.slice(-OUTPUT_CHARS)}` : v; };
const INTERRUPT = /^\[Request interrupted by user/;
const PASTED = /^\s*<pasted_content[^>]*>([\s\S]*?)<\/pasted_content[^>]*>\s*$/;

const clip = (text) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);

// A tool's arguments for the page, bounded: each long string cut, so one Write of a big file stays light.
const MAX_INPUT_STRING = 12_000;
export function toolInputOf(input) {
  const cut = (v, depth = 0) => {
    if (typeof v === 'string') return v.length > MAX_INPUT_STRING ? `${v.slice(0, MAX_INPUT_STRING)}\n… (${v.length - MAX_INPUT_STRING} caractères de plus)` : v;
    if (Array.isArray(v)) return depth > 4 ? '[…]' : v.slice(0, 100).map((x) => cut(x, depth + 1));
    if (v && typeof v === 'object') return depth > 4 ? '{…}' : Object.fromEntries(Object.entries(v).slice(0, 60).map(([k, x]) => [k, cut(x, depth + 1)]));
    return v;
  };
  return input && typeof input === 'object' ? cut(input) : {};
}

export function toolSummary(input = {}) {
  const value = input.command ?? input.file_path ?? input.pattern ?? input.skill ?? input.url ?? input.query ?? input.description ?? input.prompt;
  const text = typeof value === 'string' ? value : JSON.stringify(input);
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}

let imageSink = null;
// Where an image pasted in the terminal is kept so the page can show it; null keeps only the text.
export function setImageSink(sink) {
  imageSink = sink;
}

function imagesOf(content) {
  if (!imageSink) return [];
  return dicts(content).filter((c) => c.type === 'image' && c.source?.type === 'base64').flatMap((c) => {
    try {
      return [imageSink(Buffer.from(c.source.data, 'base64'), c.source.media_type)];
    } catch {
      return [];
    }
  });
}

const MAX_RESULT = 20_000;
const resultText = (content) => (typeof content === 'string' ? content : dicts(content).map((c) => (c.type === 'text' ? String(c.text ?? '') : c.type === 'image' ? '[image]' : '')).filter(Boolean).join('\n'));

const dicts = (value) => (Array.isArray(value) ? value.filter((v) => v && typeof v === 'object') : []);

// The answers are keyed by the question's full text; its short header is only in the echoed questions.
function answered(detail, at) {
  const headers = Object.fromEntries(dicts(detail.questions).map((q) => [q.question, q.header]));
  const notes = detail.annotations && typeof detail.annotations === 'object' ? detail.annotations : {};
  const answers = Object.entries(detail.answers).map(([text, choice]) => ({ header: headers[text] || text, choice: String(choice), notes: notes[text]?.notes || '' }));
  return { at, kind: 'answer', answers };
}

// A slash command Claude Code runs itself (/context, /cost, /model…) is written as system lines:
// the command, then its output, colours included.
const LOCAL_OUT = /<local-command-(stdout|stderr)>([\s\S]*?)<\/local-command-\1>/;
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/;
function localCommandEntries(content, at) {
  const command = COMMAND.exec(content);
  if (command) {
    const args = COMMAND_ARGS.exec(content)?.[1]?.trim();
    return [{ at, kind: 'command', text: args ? `${command[1].trim()} ${args}` : command[1].trim() }];
  }
  const out = LOCAL_OUT.exec(content);
  const text = tail(out?.[2]).replace(/^\s+/, '');
  return out && text ? [{ at, kind: 'command_output', text, isError: out[1] === 'stderr' }] : [];
}

function userEntries(line, at) {
  const content = line.message?.content;
  const detail = line.toolUseResult && typeof line.toolUseResult === 'object' ? line.toolUseResult : {};
  const results = dicts(content).filter((c) => c.type === 'tool_result').map((c) => {
    const full = resultText(c.content);
    return { at, kind: 'tool_result', id: c.tool_use_id, isError: c.is_error === true, text: full.slice(0, MAX_RESULT), size: full.length };
  });
  const answer = results.length && detail.answers && typeof detail.answers === 'object' ? [{ ...answered(detail, at), toolUseId: results[0].id }] : [];
  const texts = typeof content === 'string' ? [content] : dicts(content).filter((c) => c.type === 'text').map((c) => c.text);
  const said = texts.flatMap((text) => {
    const shellIn = SHELL_IN.exec(text);
    if (shellIn) return [{ at, kind: 'shell', text: shellIn[1].trim() }];
    const shellOut = SHELL_OUT.exec(text);
    if (shellOut) return [{ at, kind: 'shell_output', stdout: tail(shellOut[1]), stderr: tail(shellOut[2]) }];
    const command = COMMAND.exec(text);
    if (command) return [{ at, kind: 'command', text: command[1].trim() }];
    if (INTERRUPT.test(text.trim())) return [{ at, kind: 'interrupt' }];
    const pasted = PASTED.exec(text);
    if (pasted) return pasted[1].trim() ? [{ at, kind: 'prompt', text: clip(pasted[1].trim()), isPasted: true }] : [];
    if (!text.trim() || text.trimStart().startsWith('<')) return [];
    return [{ at, kind: 'prompt', text: clip(text) }];
  });
  const images = imagesOf(content);
  const prompt = said.find((e) => e.kind === 'prompt');
  if (images.length) {
    if (prompt) prompt.images = images;
    else said.push({ at, kind: 'prompt', text: '', images });
  }
  return [...said, ...results, ...answer];
}

// A message typed while Claude is working is stored only as this attachment, never as a user line.
function typedMidTurn(line, at) {
  const a = line.attachment;
  if (a?.type !== 'queued_command' || a.origin?.kind !== 'human') return [];
  const prompt = typeof a.prompt === 'string' ? a.prompt : dicts(a.prompt).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  const images = imagesOf(a.prompt);
  if (!prompt.trim() && !images.length) return [];
  const pasted = PASTED.exec(prompt);
  const text = pasted ? pasted[1].trim() : prompt;
  return [{ at, kind: 'prompt', text: clip(text), ...(pasted ? { isPasted: true } : {}), ...(images.length ? { images } : {}) }];
}

function assistantEntries(line, at) {
  return dicts(line.message?.content).flatMap((c) => {
    if (c.type === 'text' && c.text?.trim()) return [{ at, kind: 'reply', text: clip(c.text) }];
    // The real reasoning is stored empty; a thinking block with text is a message the TUI shows.
    if (c.type === 'thinking') return c.thinking?.trim() ? [{ at, kind: 'thinking', text: clip(c.thinking) }] : [];
    if (c.type === 'tool_use' && c.name === 'AskUserQuestion') {
      const questions = dicts(c.input?.questions).map((q) => {
        const options = dicts(q.options);
        const descriptions = options.map((o) => o.description || '');
        return { header: q.header || '', text: q.question || '', options: options.map((o) => o.label || ''), multiSelect: q.multiSelect === true, ...(descriptions.some(Boolean) && { descriptions }) };
      });
      return [{ at, kind: 'question', toolUseId: c.id, questions }];
    }
    if (c.type === 'tool_use') return [{ at, kind: 'tool', id: c.id, name: c.name, summary: toolSummary(c.input), input: toolInputOf(c.input) }];
    return [];
  });
}

export function entriesOf(line) {
  if (!line || line.isSidechain || line.isMeta) return [];
  const at = line.timestamp;
  if (line.type === 'user' && line.isCompactSummary) {
    const c = line.message?.content;
    const text = typeof c === 'string' ? c : (Array.isArray(c) ? c : []).filter((x) => x?.type === 'text').map((x) => x.text).join('\n');
    return [{ at, kind: 'compact_summary', text: clip(text) }];
  }
  if (line.type === 'user') return userEntries(line, at);
  if (line.type === 'assistant') return assistantEntries(line, at);
  if (line.type === 'attachment') return typedMidTurn(line, at);
  if (line.type === 'system' && line.subtype === 'local_command') return localCommandEntries(String(line.content ?? ''), at);
  if (line.type === 'system' && line.subtype === 'compact_boundary') return [{ at, kind: 'compact', trigger: line.compactMetadata?.trigger ?? null, preTokens: line.compactMetadata?.preTokens ?? null }];
  if (line.type === 'system' && line.subtype === 'turn_duration' && Number.isInteger(line.durationMs)) return [{ at, kind: 'turn', ms: line.durationMs }];
  return [];
}
