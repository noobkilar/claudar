// Which followed sessions run something older than the workstation: a layer that changed since they
// opened, or an old Claude Code. `staleByHook` is what the addons answered, `{ [sessionId]: reason }`, or null.
export async function sessionBuilds({ rows, staleByHook, claudeOf }) {
  const entries = await Promise.all(rows.filter((r) => r.pane).map(async (row) => {
    const claude = await claudeOf(row.pane);
    const reason = staleByHook?.[row.sessionId] ?? null;
    return [row.pane, { isLayerStale: Boolean(reason), isClaudeOutdated: Boolean(claude?.isOutdated), reason }];
  }));
  return Object.fromEntries(entries);
}

const isAnswer = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Several addons may answer for one session: their reasons are read one after the other.
export function mergeReasons(answers) {
  const valid = answers.filter(isAnswer);
  if (!valid.length) return null;
  const merged = {};
  for (const [id, reason] of valid.flatMap(Object.entries)) {
    if (typeof reason === 'string' && reason) merged[id] = merged[id] ? `${merged[id]}, ${reason}` : reason;
  }
  return merged;
}
