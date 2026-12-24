// Which followed sessions run something older than the workstation: a layer that changed since they
// opened, or an old Claude Code. `staleByHook` is what the addons answered, `{ [sessionId]: reason }`;
// null when none did, and a mod's own notice in the terminal decides.
export async function sessionBuilds({ rows, staleByHook, readNotice, claudeOf }) {
  const entries = await Promise.all(rows.filter((r) => r.pane).map(async (row) => {
    const [isNoticed, claude] = await Promise.all([staleByHook ? false : readNotice(row.pane), claudeOf(row.pane)]);
    const reason = staleByHook?.[row.sessionId] ?? null;
    return [row.pane, { isLayerStale: staleByHook ? Boolean(reason) : isNoticed, isClaudeOutdated: Boolean(claude?.isOutdated), reason }];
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
