export const successorOf = (rows, sessionId) => rows.find((r) => r.clearedFrom?.includes(sessionId)) ?? null;

export const pendingAfterClear = (items) => items.filter((p) => !/^\s*\/clear(\s|$)/.test(p.text)).sort((a, b) => a.at - b.at);

// Newest first: the tabs of the latest conversation win over an older one's.
export const goneAncestorsOf = (row, liveIds) => (row.clearedFrom ?? []).filter((id) => !liveIds.has(id)).reverse();
