// What the runner's ledger rows add up to: no DOM, so the sums are tested on their own.

export const tokensOf = (e) => (e.inputTokens || 0) + (e.outputTokens || 0) + (e.cacheReadTokens || 0) + (e.cacheWriteTokens || 0);

// The points of a limit window a job took: the runner's estimate, else the readings' difference.
// A window that reset during the job ends below its start: nothing measurable was taken.
export function deltaOf(window) {
  if (!window) return 0;
  if (typeof window.jobPoints === 'number') return window.jobPoints;
  return window.start !== null && window.end !== null ? Math.max(0, window.end - window.start) : 0;
}

export function sum(rows) {
  const acc = { jobs: 0, failed: 0, tokens: 0, cacheRead: 0, cacheWrite: 0, out: 0, ms: 0, turns: 0, measured: 0, five: 0, week: 0 };
  for (const e of rows) {
    acc.jobs++;
    if (e.status !== 'done') acc.failed++;
    acc.tokens += tokensOf(e);
    acc.cacheRead += e.cacheReadTokens || 0;
    acc.cacheWrite += e.cacheWriteTokens || 0;
    acc.out += e.outputTokens || 0;
    acc.ms += e.durationMs || 0;
    acc.turns += e.turns || 0;
    if (e.limits) {
      acc.measured++;
      acc.five += deltaOf(e.limits.fiveHour);
      acc.week += deltaOf(e.limits.sevenDay);
    }
  }
  return acc;
}

export function groupBy(rows, keyOf) {
  const groups = new Map();
  for (const e of rows) {
    const key = keyOf(e);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  return [...groups].map(([key, members]) => ({ key, rows: members, ...sum(members) }));
}

// Each facet reads a row; `null` is a row without it, and the page words that itself.
const FACET_READERS = {
  caller: (e) => e.caller || null,
  family: (e) => (e.purpose ? String(e.purpose).split(':')[0] : null),
  purpose: (e) => e.purpose || null,
  repo: (e) => e.repo || null,
  ref: (e) => e.ref || null,
  status: (e) => e.status || null,
  model: (e) => (e.models?.length ? e.models.join(', ') : null),
};
export const FACET_KEYS = Object.keys(FACET_READERS);
export const facetValue = (facet, e) => FACET_READERS[facet](e);

// What a filter holds for a row that has no value for the facet.
export const NONE = '∅';

export const matchesFilters = (e, filters, except = null) =>
  FACET_KEYS.every((facet) => facet === except || !filters[facet] || (facetValue(facet, e) ?? NONE) === filters[facet]);

const day = (d) => d.toISOString().slice(0, 10);
const RANGES = {
  today: (now) => [day(now), day(now)],
  7: (now) => [day(new Date(now - 6 * 864e5)), day(now)],
  month: (now) => [`${day(now).slice(0, 7)}-01`, day(now)],
  30: (now) => [day(new Date(now - 29 * 864e5)), day(now)],
  all: () => ['', ''],
};
// An object puts integer-like keys first, so the order is spelled out.
export const PRESET_KEYS = ['today', '7', 'month', '30', 'all'];
export const presetRange = (key, now = new Date()) => RANGES[key](now);

// The ledger comes from the runner's callers: only a web link is ever put in an href.
export const safeLink = (url) => (/^https?:\/\//i.test(String(url ?? '')) ? String(url) : null);
