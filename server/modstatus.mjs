import { profile } from './profile.mjs';
// Mods print their status ("⚠ <mod>: …") under Claude Code's prompt box, which herdr can
// read: Claudar copies those lines instead of asking each mod to write them somewhere.
const RULE = /^\s*─{10,}\s*$/;
const MOD_LINE = /^\s*⚠\s+([\w.-]+):\s+(.+?)\s*$/;

// Claude Code cuts a status line at the pane's width. A mod's notices may end with fixed text (the
// profile's modNoticeEndings), so a cut that falls inside one of these endings is put back; any other
// cut is shown as it is.
const FIXED_ENDINGS = () => profile().modNoticeEndings ?? [];
const MIN_KEPT = 3;

export function completeCut(text, endings = FIXED_ENDINGS()) {
  if (!text.endsWith('…')) return text;
  const kept = text.slice(0, -1);
  for (const ending of endings) {
    for (let n = ending.length - 1; n >= MIN_KEPT; n -= 1) {
      if (kept.endsWith(ending.slice(0, n))) return kept.slice(0, kept.length - n) + ending;
    }
  }
  return text;
}

export function modStatusLines(screen) {
  const lines = String(screen ?? '').split('\n');
  let below = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) if (RULE.test(lines[i])) { below = i; break; }
  if (below < 0) return [];
  return lines.slice(below + 1).flatMap((l) => { const m = MOD_LINE.exec(l); return m ? [{ mod: m[1], text: completeCut(m[2]) }] : []; });
}
