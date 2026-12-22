import { PING_TEXT } from './pings.mjs';
import { pingIntervalMs, keepAliveCostPerHour } from './usage.mjs';

const PINGABLE = new Set(['idle', 'done']);

export function createKeepAlive({ herdr, now = Date.now }) {
  const lastPingAt = new Map();
  return {
    async tick(rows, ttlOf) {
      const pinged = [];
      for (const r of rows) {
        if (!r.keepAlive || !PINGABLE.has(r.status) || !r.sessionId) continue;
        const interval = pingIntervalMs(ttlOf(r.sessionId));
        const since = Math.max(Date.parse(r.lastActivityAt ?? 0) || 0, lastPingAt.get(r.sessionId) ?? 0);
        const ttlMs = ttlOf(r.sessionId) === '1h' ? 3_600_000 : 300_000;
        if (now() - since < interval || now() - since >= ttlMs) continue;
        lastPingAt.set(r.sessionId, now());
        try {
          await herdr.prompt(r.pane, PING_TEXT);
          pinged.push(r.sessionId);
        } catch {}
      }
      return pinged;
    },
  };
}

export function decorate(rows, ttlOf, contextOf) {
  return rows.map((r) => {
    if (!r.keepAlive) return r;
    const ttl = ttlOf(r.sessionId);
    return { ...r, keepAliveWarning: ttl !== '1h', keepAliveCostPerHour: keepAliveCostPerHour({ contextTokens: contextOf(r.sessionId), ttl }) };
  });
}
