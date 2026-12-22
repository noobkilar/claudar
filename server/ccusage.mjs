import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// ccusage itself, run in the background: the days every 5 min (about 10 s over a month of
// transcripts), the active 5 h block every minute. The status line reads the cached summary, so
// it never waits on ccusage. Costs are ccusage's API-equivalent prices, not what the plan bills.
export const usageCachePath = () => join(process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid()}`, 'claudar', 'ccusage.json');
const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const costById = (report) => Object.fromEntries((report?.session ?? []).filter((x) => x.period && x.totalCost > 0).map((x) => [x.period, x.totalCost]));

export function summarize({ daily, blocks, sessionsToday = null, sessionsWeek = null, now = new Date() }) {
  const days = (daily?.daily ?? []).map((d) => ({ date: d.period ?? d.date, cost: d.totalCost ?? 0, tokens: d.totalTokens ?? 0 }));
  const today = days.find((d) => d.date === iso(now)) ?? { date: iso(now), cost: 0, tokens: 0 };
  const weekStart = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6));
  const b = (blocks?.blocks ?? []).find((x) => x.isActive) ?? null;
  return {
    today,
    week: { cost: days.filter((d) => d.date >= weekStart).reduce((t, d) => t + d.cost, 0) },
    month: { cost: days.filter((d) => d.date >= iso(new Date(now.getFullYear(), now.getMonth(), 1))).reduce((t, d) => t + d.cost, 0) },
    days: days.slice(-14),
    sessions: sessionsToday || sessionsWeek ? { today: costById(sessionsToday), week: costById(sessionsWeek) } : null,
    block: b && {
      start: b.startTime, end: b.endTime, cost: b.costUSD ?? 0, tokens: b.totalTokens ?? 0,
      costPerHour: b.burnRate?.costPerHour ?? null,
      projectedCost: b.projection?.totalCost ?? null,
      remainingMinutes: b.projection?.remainingMinutes ?? null,
    },
  };
}

export function readUsageCache(path = usageCachePath(), { now = Date.now(), maxAgeMs = 15 * 60_000 } = {}) {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'));
    return now - (value.at ?? 0) < maxAgeMs ? value : null;
  } catch {
    return null;
  }
}

// The service's PATH may have no version-manager directory: ccusage is looked for beside the node that
// runs Claudar (where npm -g put it), and run with that node rather than through its shebang.
const besideNode = join(dirname(process.execPath), 'ccusage');
export function createCcusage({ exec = run, path = usageCachePath(), now = () => new Date(), bin = existsSync(besideNode) ? besideNode : 'ccusage' } = {}) {
  let daily = null;
  let blocks = null;
  let sessionsToday = null;
  let sessionsWeek = null;
  let error = null;
  let lastDaily = 0;
  let isRunning = false;
  const json = async (args) => {
    const [file, argv] = bin.includes('/') ? [process.execPath, [bin, ...args]] : [bin, args];
    return JSON.parse((await exec(file, [...argv, '--json', '--offline'], { timeout: 90_000, maxBuffer: 64 << 20 })).stdout);
  };

  function write() {
    const value = { at: Date.now(), error, ...summarize({ daily, blocks, sessionsToday, sessionsWeek, now: now() }) };
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(`${path}.tmp`, JSON.stringify(value));
    renameSync(`${path}.tmp`, path);
    return value;
  }

  async function refresh({ force = false } = {}) {
    if (isRunning) return null;
    isRunning = true;
    try {
      blocks = await json(['blocks', '--active']);
      if (force || Date.now() - lastDaily > 5 * 60_000 || !daily) {
        const d = now();
        daily = await json(['daily', '--since', ymd(new Date(d.getFullYear(), d.getMonth(), Math.min(1, d.getDate() - 13)))]);
        // Per session, so Claudar can add costs up per worktree.
        sessionsWeek = await json(['session', '--since', ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 6))]);
        sessionsToday = await json(['session', '--since', ymd(d)]);
        lastDaily = Date.now();
      }
      error = null;
    } catch (err) {
      error = err.code === 'ENOENT' ? 'ccusage absent : npm install -g ccusage' : String(err.message ?? err).slice(0, 200);
    } finally {
      isRunning = false;
    }
    return write();
  }

  return {
    refresh,
    start(isWanted = () => true) {
      const tick = () => { if (isWanted()) refresh().catch(() => {}); };
      tick();
      setInterval(tick, 60_000).unref();
    },
    state: () => readUsageCache(path) ?? { error: error ?? 'en calcul' },
  };
}
