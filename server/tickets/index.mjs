// Every enabled source in one list, newest first.
const CACHE_MS = 120_000;

export function createTickets({ sources, now = Date.now }) {
  const cache = new Map();
  async function read(source, isFresh, isAll) {
    const key = `${source.id}:${isAll}`;
    const kept = cache.get(key);
    if (!isFresh && kept && now() - kept.at < CACHE_MS) return kept.value;
    const value = await source.list({ isAll }).catch(() => ({ tickets: [], why: 'network' }));
    // A failure is not kept: the next opening tries again.
    if (value.why === null) cache.set(key, { at: now(), value });
    return value;
  }

  // isAll: the closed and done tickets too, each with its own status.
  async function list({ isFresh = false, isAll = false } = {}) {
    const reads = await Promise.all(sources.map(async (source) => ({ source: source.id, ...(await read(source, isFresh, isAll)) })));
    return {
      sources: reads.map(({ source, why }) => ({ source, isAvailable: why === null || why === 'partial', why })),
      tickets: reads.flatMap((r) => r.tickets).sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))),
    };
  }

  const byId = async (id, options) => (await list(options)).tickets.find((t) => t.id === id) ?? null;

  return { list, find: async (id) => (await byId(id)) ?? (await byId(id, { isFresh: true })) ?? byId(id, { isAll: true }) };
}
