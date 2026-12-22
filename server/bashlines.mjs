import { createLineCache } from './linecache.mjs';

// The Bash calls of a transcript and their results, in the shape scriptRunsOf and testRunsOf read.
function bashPartsOf(line, memo) {
  memo.ids ??= new Set();
  const content = Array.isArray(line?.message?.content) ? line.message.content : [];
  const parts = [];
  for (const c of content) {
    // An api-request-blob line repeats tool_use parts after their result: keep the first only.
    if (c?.type === 'tool_use' && c.name === 'Bash') { if (!memo.ids.has(c.id)) { memo.ids.add(c.id); parts.push(c); } }
    else if (c?.type === 'tool_result' && memo.ids.has(c.tool_use_id)) parts.push(c);
  }
  return parts.length ? { timestamp: line.timestamp, isSidechain: line.isSidechain, message: { content: parts } } : undefined;
}

export const bashLinesOf = createLineCache(bashPartsOf);
