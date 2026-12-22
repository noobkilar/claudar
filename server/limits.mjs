import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const statusDir = () => join(process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid()}`, 'claudar', 'status');

function readAll(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json') && !f.endsWith('.input.json'))
    .flatMap((f) => {
      try {
        return [JSON.parse(readFileSync(join(dir, f), 'utf8'))];
      } catch {
        return [];
      }
    });
}

// The limits are the account's, whichever session saw them, but a session at rest rewrites its
// status line with the figures it last received and a fresh timestamp. So the newest line is not the
// truth: within one window usage only grows, so the window that resets last wins, and in it the
// highest percent any session reports.
// Claude Code reports the fill as a percentage of the auto-compact window tuned for the model, not
// of the model window: the window is read back from the tokens in context and that percentage.
function contextOf(cw) {
  const u = cw.current_usage;
  const used = u ? (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) : null;
  const size = cw.context_window_size ?? null;
  let compactWindow = size;
  if (used && cw.used_percentage >= 10) {
    compactWindow = Math.round((used * 100) / cw.used_percentage / 50_000) * 50_000;
    if (size && compactWindow > size) compactWindow = size;
  }
  return { percent: cw.used_percentage, size, used, compactWindow };
}

export function readStatus(dir = statusDir()) {
  const all = readAll(dir).filter((s) => s.session_id);
  const withLimits = all.filter((s) => s.rate_limits);
  // The reading kept for a window, with the time it was taken: the earliest line showing the highest percent.
  const readingOf = (key) => {
    const readings = withLimits.map((s) => ({ at: s.at ?? 0, w: s.rate_limits[key] })).filter((r) => r.w && r.w.used_percentage != null);
    if (!readings.length) return null;
    const resetsAt = Math.max(...readings.map((r) => r.w.resets_at ?? 0));
    const current = readings.filter((r) => (r.w.resets_at ?? 0) === resetsAt);
    const percent = Math.max(...current.map((r) => r.w.used_percentage));
    const at = Math.min(...current.filter((r) => r.w.used_percentage === percent).map((r) => r.at));
    return { at, window: { percent, resetsAt: resetsAt || null } };
  };
  const five = readingOf('five_hour');
  const seven = readingOf('seven_day');
  const limits = withLimits.length
    ? { at: (five ?? seven)?.at || Math.max(...withLimits.map((s) => s.at ?? 0)) || null, fiveHour: five?.window ?? null, sevenDay: seven?.window ?? null }
    : null;
  const cacheBySession = Object.fromEntries(all.map((s) => [s.session_id, s.prompt_cache ? { isWarm: s.prompt_cache.warm === true, hitRatio: s.prompt_cache.hit_ratio ?? null, at: s.at } : null]));
  const contextBySession = Object.fromEntries(all.filter((s) => s.context_window?.used_percentage != null).map((s) => [s.session_id, contextOf(s.context_window)]));
  const markedSessions = new Set(all.filter((s) => s.is_claudar).map((s) => s.session_id));
  const paneBySession = Object.fromEntries(all.map((s) => [s.session_id, s.pane ?? null]));
  return { limits, cacheBySession, contextBySession, markedSessions, paneBySession };
}

// What one weighted token costs of a limit window, measured at a status-line reading: the window's
// percent over every token spent from its start to that reading. The reading is stamped in seconds,
// the spends in milliseconds. Null when nothing was spent yet.
export function percentPerToken({ percent, start, atSeconds, now }, totalBetween) {
  const until = atSeconds ? atSeconds * 1000 : now;
  const total = totalBetween(start, until);
  return total > 0 ? percent / total : null;
}

// The rate fitted on every reading of a window so far: each reading is a pair (tokens spent since the
// window began, percent shown). One integer reading alone makes the rate jump at every tick and every
// share with it; a least-squares line through the origin over all of them barely moves.
export function fittedRate(readings) {
  const usable = readings.filter(([tokens]) => tokens > 0);
  const across = usable.reduce((n, [tokens]) => n + tokens * tokens, 0);
  return across > 0 ? usable.reduce((n, [tokens, percent]) => n + tokens * percent, 0) / across : null;
}
