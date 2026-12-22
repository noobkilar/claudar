const KEPT_FINISHED = 100;
const NAMED_MAX = 5;

// A page that loads forever leaves no trace unless the loop's stall is logged with what ran in it.
export function createLoopWatch({ thresholdMs = 500, intervalMs = 100, clock = Date.now, log = console.warn } = {}) {
  let lastAt = clock();
  let timer = null;
  const running = new Set();
  const finished = [];

  const track = (label) => {
    const entry = { label, startedAt: clock(), endedAt: null };
    running.add(entry);
    return () => {
      entry.endedAt = clock();
      running.delete(entry);
      finished.push(entry);
      if (finished.length > KEPT_FINISHED) finished.shift();
    };
  };

  const check = () => {
    const now = clock();
    const lagMs = now - lastAt - intervalMs;
    const since = lastAt;
    lastAt = now;
    if (lagMs < thresholdMs) return;
    const names = [...new Set([...finished, ...running].filter((e) => e.endedAt === null || e.endedAt > since).map((e) => e.label))];
    const shown = names.slice(0, NAMED_MAX).join(', ');
    log(`claudar: event loop blocked ${lagMs} ms${shown ? `, during: ${shown}${names.length > NAMED_MAX ? ` and ${names.length - NAMED_MAX} more` : ''}` : ''}`);
  };

  const start = () => {
    lastAt = clock();
    timer = setInterval(check, intervalMs);
    timer.unref();
  };
  const stop = () => clearInterval(timer);

  return { track, check, start, stop };
}
