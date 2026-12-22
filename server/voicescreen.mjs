// What the hidden Claude Code session shows, read from `tmux capture-pane -p`.
const RULE = /^─{10,}/;
const LEVEL_BAR = /[▁▂▃▄▅▆▇█]+\s*$/;

function boxOf(screen) {
  const lines = String(screen ?? '').split('\n');
  for (let i = lines.length - 1; i > 0; i -= 1) {
    if (!lines[i].startsWith('❯') || !RULE.test(lines[i - 1])) continue;
    const end = lines.findIndex((l, n) => n > i && RULE.test(l));
    return end < 0 ? null : { typed: lines.slice(i, end), footer: lines.slice(end + 1) };
  }
  return null;
}

export function screenStateOf(screen) {
  if (boxOf(screen)) return 'ready';
  if (/safety check|trust this folder/i.test(screen)) return 'untrusted';
  if (/select login method|choose the text style|\/login/i.test(screen)) return 'login';
  return 'starting';
}

export function promptTextOf(screen) {
  const typed = boxOf(screen)?.typed ?? [];
  return typed.map((l) => l.slice(2).trim()).join(' ').replace(LEVEL_BAR, '').trim();
}

export const isListening = (screen) => /listening…|keep holding/i.test((boxOf(screen)?.footer ?? []).join('\n'));
