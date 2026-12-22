// Which items of a long list are drawn, from their heights and the part of the list on screen.
const LW_OVERSCAN = 5;

export function windowOf({ count, size, heightOf, top, bottom, start = null }) {
  let first = 0;
  let edge = 0;
  while (first < count - 1 && edge + heightOf(first) <= top) edge += heightOf(first++);
  let last = first;
  while (last < count - 1 && edge + heightOf(last) < bottom) edge += heightOf(last++);
  const span = last - first + 1;
  const total = Math.min(count, Math.max(size, span + 2 * LW_OVERSCAN));
  // Some slack before it moves, so that a small scroll redraws nothing.
  const margin = Math.floor((total - span) / 4);
  const isKept = start !== null && start <= Math.max(0, first - margin) && start + total >= Math.min(count, last + 1 + margin);
  const from = Math.max(0, Math.min(count - total, isKept ? start : first - Math.floor((total - span) / 2)));
  return { start: from, end: from + total };
}

export function segmentsOf({ count, start, end, pinned, heightOf }) {
  const wanted = new Set(pinned.filter((i) => i >= 0 && i < count));
  for (let i = start; i < end; i++) wanted.add(i);
  const segments = [];
  let gap = 0;
  for (let i = 0; i < count; i++) {
    if (!wanted.has(i)) { gap += heightOf(i); continue; }
    if (gap || !segments.length) segments.push({ gap });
    segments.push({ index: i });
    gap = 0;
  }
  segments.push({ gap });
  return segments;
}
