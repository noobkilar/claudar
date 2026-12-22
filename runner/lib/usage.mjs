// What each run cost, kept forever in an append-only JSONL ledger: the job list keeps the last 100,
// the ledger is what answers "how much over a month". costUsd is Claude Code's list-price estimate;
// on a subscription it measures quota spent, not money billed.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

export function usageOf(parsed) {
  if (!parsed || !parsed.usage) return null;
  const u = parsed.usage;
  return {
    models: Object.keys(parsed.modelUsage || {}),
    inputTokens: u.input_tokens || 0,
    outputTokens: u.output_tokens || 0,
    cacheReadTokens: u.cache_read_input_tokens || 0,
    cacheWriteTokens: u.cache_creation_input_tokens || 0,
    costUsd: Number(parsed.total_cost_usd) || 0,
  };
}

// The account's windows as the run saw them, from its first to its last rate_limit_event, in
// percent. The first event arrives after the first API call, so `start` already includes it; and
// the windows are the account's, so whatever else ran meanwhile (an interactive session) is in the
// difference too. `null` when the stream carried none.
export function limitsOf(events) {
  const windowsOf = (info) => info?.unifiedWindows || null;
  const seen = events.map(windowsOf).filter(Boolean);
  if (!seen.length) return null;
  const first = seen[0], last = seen.at(-1);
  const pct = (w) => (typeof w?.utilization === "number" ? Math.round(w.utilization * 100) : null);
  const one = (key) => (last[key] || first[key]
    ? { start: pct(first[key]), end: pct(last[key]), resetsAt: last[key]?.resetsAt ? new Date(last[key].resetsAt * 1000).toISOString() : null }
    : null);
  return { fiveHour: one("five_hour"), sevenDay: one("seven_day") };
}

/** The job's own reading as the start, the probe's as the end; either alone when the other is missing. */
export function spanLimits(job, probe) {
  if (!job && !probe) return null;
  const one = (key) => {
    const a = job?.[key], b = probe?.[key];
    if (!a && !b) return null;
    return { start: (a || b).start, end: (b || a).end, resetsAt: (b || a).resetsAt };
  };
  return { fiveHour: one("fiveHour"), sevenDay: one("sevenDay") };
}

export function ledgerEntry(job) {
  const usage = job.result?.usage || job.usage || null;
  return {
    at: job.endedAt, jobId: job.id, caller: job.caller, purpose: job.request?.purpose || null,
    repo: job.request?.repo || null, ref: job.request?.ref || null, refUrl: job.request?.refUrl || null, status: job.status,
    turns: job.result?.turns ?? null, durationMs: job.result?.durationMs ?? null,
    ...(usage || { models: [], inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 }),
    hasUsage: Boolean(usage),
    limits: job.result?.limits || job.limits || null,
  };
}

export function appendLedger(file, entry) {
  if (!file) return;
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(entry) + "\n");
}

export function readLedger(file) {
  let raw = "";
  try { raw = readFileSync(file, "utf8"); } catch { return []; }
  return raw.split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}

const tokensOf = (e) => e.inputTokens + e.outputTokens + e.cacheReadTokens + e.cacheWriteTokens;

// The purpose's family: "analysis:<pass>" and "analysis:<other pass>" add up under "analysis".
const familyOf = (purpose) => String(purpose || "unknown").split(":")[0];

/** `since` and `until` are days (`YYYY-MM-DD`), both included. */
export function between(entries, { since = null, until = null } = {}) {
  return entries.filter((e) => {
    const day = String(e.at || "").slice(0, 10);
    return (!since || day >= since) && (!until || day <= until);
  });
}

// The estimated share when there is one (account-share.mjs); otherwise the readings' difference,
// where a window that reset during the job ends below its start and nothing measurable was taken.
const pointsOf = (w) => {
  if (!w) return 0;
  if (typeof w.jobPoints === "number") return w.jobPoints;
  return w.start !== null && w.end !== null ? Math.max(0, w.end - w.start) : 0;
};

const round2 = (n) => Math.round(n * 100) / 100;

export function summarize(entries, { since = null, until = null } = {}) {
  const rows = between(entries, { since, until });
  const blank = () => ({ jobs: 0, failed: 0, tokens: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, measured: 0, fiveHourPoints: 0, sevenDayPoints: 0 });
  const add = (acc, e) => {
    acc.jobs++; if (e.status !== "done") acc.failed++;
    acc.tokens += tokensOf(e); acc.inputTokens += e.inputTokens; acc.outputTokens += e.outputTokens;
    acc.cacheReadTokens += e.cacheReadTokens; acc.cacheWriteTokens += e.cacheWriteTokens;
    acc.costUsd = Math.round((acc.costUsd + e.costUsd) * 1e4) / 1e4;
    if (e.limits) { acc.measured++; acc.fiveHourPoints = round2(acc.fiveHourPoints + pointsOf(e.limits.fiveHour)); acc.sevenDayPoints = round2(acc.sevenDayPoints + pointsOf(e.limits.sevenDay)); }
    return acc;
  };
  const total = blank(), byDay = {}, byPurpose = {}, byCaller = {}, byRepo = {};
  for (const e of rows) {
    add(total, e);
    add(byDay[String(e.at || "").slice(0, 10)] ||= blank(), e);
    add(byPurpose[familyOf(e.purpose)] ||= blank(), e);
    add(byCaller[e.caller || "unknown"] ||= blank(), e);
    add(byRepo[e.repo || "unknown"] ||= blank(), e);
  }
  return { since, until, firstAt: rows[0]?.at || null, lastAt: rows.at(-1)?.at || null, total, byDay, byPurpose, byCaller, byRepo };
}
