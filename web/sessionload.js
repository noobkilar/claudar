const LOAD_DELAYS_MS = [300, 1000, 2000, 5000];

// Asks until it answers or nobody wants it any more: a restarting server or a stalled connection
// must not leave the page on its skeleton.
export async function loadWithRetry(request, { isWanted, onFail = () => {}, timeoutMs = 10_000, delaysMs = LOAD_DELAYS_MS, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  for (let attempt = 0; isWanted(); attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
    const startedAt = Date.now();
    try {
      const res = await request(controller.signal);
      if (res.ok) return isWanted() ? res.data : null;
      onFail({ reason: String(res.status), durationMs: Date.now() - startedAt, attempt });
    } catch (err) {
      onFail({ reason: err.message, durationMs: Date.now() - startedAt, attempt });
    } finally {
      clearTimeout(timer);
    }
    await wait(delaysMs[Math.min(attempt, delaysMs.length - 1)]);
  }
  return null;
}
