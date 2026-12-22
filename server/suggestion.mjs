// After a turn Claude Code proposes a next prompt as dimmed (SGR 2) text in the empty prompt box.
// What the user typed in the terminal is not dimmed, so only dimmed text right after ❯ counts.
const ANSI = /\u001b\[[0-9;]*m/g;
const RULE = /^─{10,}/;
// Claude Code may open a line with colour resets before the ❯: they carry no text.
const LEADING_SGR = /^(?:\u001b\[[0-9;]*m)+/;
const linesOf = (screen) => String(screen ?? '').split(/\r?\n/).map((l) => l.replace(/\r$/, '').replace(LEADING_SGR, ''));
const DIM_AFTER_PROMPT = /^❯[\s ]*(?:\u001b\[0m)?\u001b\[2m([^\u001b]+)\u001b\[0m\s*$/;
// Claude Code's own dimmed hints in the empty prompt box: not a suggestion to send.
const HINT = /^Press up to edit queued messages$/;

export function suggestionOf(screen) {
  const lines = linesOf(screen);
  for (let i = lines.length - 1; i > 0; i -= 1) {
    if (!lines[i].startsWith('❯')) continue;
    if (!RULE.test(lines[i - 1].replace(ANSI, '').trim())) return null;
    const m = DIM_AFTER_PROMPT.exec(lines[i]);
    const text = m ? m[1].trim() : '';
    return text && !HINT.test(text) ? text : null;
  }
  return null;
}

// True when the prompt box holds nothing the developer typed: empty, or only Claude Code's dimmed suggestion.
export function isPromptEmpty(screen) {
  const lines = linesOf(screen);
  for (let i = lines.length - 1; i > 0; i -= 1) {
    if (!lines[i].startsWith('❯')) continue;
    if (!RULE.test(lines[i - 1].replace(ANSI, '').trim())) return false;
    const end = lines.findIndex((l, n) => n > i && RULE.test(l.replace(ANSI, '').trim()));
    // A draft may open with an empty line: every line down to the closing rule counts.
    const box = lines.slice(i, end < 0 ? i + 1 : end);
    const typed = box.map((l) => l.replace(/\u001b\[2m[^\u001b]*\u001b\[0m/g, '').replace(ANSI, '')).join('').slice(1);
    return typed.replace(/[\s ]/g, '') === '';
  }
  return false;
}

// What is typed and not sent in the prompt box, down to the rule that closes it; null when there is none.
export function draftOf(screen) {
  const lines = linesOf(screen);
  for (let i = lines.length - 1; i > 0; i -= 1) {
    if (!lines[i].startsWith('❯')) continue;
    if (!RULE.test(lines[i - 1].replace(ANSI, '').trim())) return null;
    const end = lines.findIndex((l, n) => n > i && RULE.test(l.replace(ANSI, '').trim()));
    if (end < 0) return null;
    const typed = lines.slice(i, end).map((l) => l.replace(/\u001b\[2m[^\u001b]*\u001b\[0m/g, '').replace(ANSI, '').slice(2).trimEnd());
    return typed.join('\n').trim() || null;
  }
  return null;
}
