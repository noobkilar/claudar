// What share of an account window one job took. The account reports its 5-hour and weekly windows
// in whole points, so a job of a few minutes reads as +0: its share is estimated instead, as its
// weighted tokens over everything the account spent in the same window up to the job's end. The
// account's spend is this workstation's Claude Code transcripts plus the runner's own ledger
// (runner jobs keep no transcript). Use on another machine or in the cloud is invisible here, so
// the share is an upper bound when the account is used elsewhere too.
import { closeSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { join } from "node:path";

const HOUR_MS = 3600_000;
export const WINDOW_MS = { fiveHour: 5 * HOUR_MS, sevenDay: 7 * 24 * HOUR_MS };

// List-price ratios: output costs 5 inputs, a cache write 1.25 (5 min) or 2 (1 h), a cache read 0.1;
// Opus 5 times Haiku, Sonnet 3 times. Only the ratios matter, both sides of the share use them.
const MODEL_WEIGHTS = [[/opus-4-[01]|opus-4-20|3-opus/, 15], [/opus/, 5], [/sonnet/, 3], [/haiku/, 1]];
export const modelWeight = (model) => MODEL_WEIGHTS.find(([re]) => re.test(String(model || "")))?.[1] ?? 5;

export function weightedTokens({ input = 0, output = 0, cacheWrite5m = 0, cacheWrite1h = 0, cacheRead = 0 }, model) {
  return modelWeight(model) * (input + 5 * output + 1.25 * cacheWrite5m + 2 * cacheWrite1h + 0.1 * cacheRead);
}

export const ledgerUnits = (e) => weightedTokens({ input: e.inputTokens || 0, output: e.outputTokens || 0, cacheWrite5m: e.cacheWriteTokens || 0, cacheRead: e.cacheReadTokens || 0 }, e.models?.[0]);

function transcriptUnits(usage, model) {
  const split = usage.cache_creation;
  const write1h = split ? split.ephemeral_1h_input_tokens || 0 : 0;
  const write5m = split ? split.ephemeral_5m_input_tokens || 0 : usage.cache_creation_input_tokens || 0;
  return weightedTokens({ input: usage.input_tokens || 0, output: usage.output_tokens || 0, cacheWrite5m: write5m, cacheWrite1h: write1h, cacheRead: usage.cache_read_input_tokens || 0 }, model);
}

const CHUNK_BYTES = 8 << 20;

/** Per-minute spend read from the transcripts, kept in memory and read incrementally from each file's last offset. */
export function createTranscriptIndex({ roots, keepMs = WINDOW_MS.sevenDay + 24 * HOUR_MS, now = Date.now } = {}) {
  const files = new Map();

  function ingest(f, line) {
    if (!line.includes('"usage"')) return;
    let entry;
    try { entry = JSON.parse(line); } catch { return; }
    const msg = entry.message;
    if (entry.type !== "assistant" || !msg?.usage || msg.model === "<synthetic>") return;
    // A streamed message is written once per content block, each line repeating the same usage.
    const id = msg.id && `${msg.id}:${entry.requestId || ""}`;
    if (id && f.recentIds.includes(id)) return;
    if (id) { f.recentIds.push(id); if (f.recentIds.length > 64) f.recentIds.shift(); }
    const minute = Math.floor(Date.parse(entry.timestamp) / 60_000);
    if (!Number.isFinite(minute)) return;
    f.minutes.set(minute, (f.minutes.get(minute) || 0) + transcriptUnits(msg.usage, msg.model));
  }

  function readFrom(path, f, size) {
    const fd = openSync(path, "r");
    try {
      const buf = Buffer.alloc(Math.min(CHUNK_BYTES, size - f.offset));
      while (f.offset < size) {
        const n = readSync(fd, buf, 0, Math.min(buf.length, size - f.offset), f.offset);
        if (!n) break;
        f.offset += n;
        const lines = (f.partial + buf.toString("utf8", 0, n)).split("\n");
        f.partial = lines.pop();
        for (const line of lines) ingest(f, line);
      }
    } finally { closeSync(fd); }
  }

  function refresh() {
    const since = now() - keepMs;
    const oldestMinute = Math.floor(since / 60_000);
    for (const root of roots) {
      let names = [];
      try { names = readdirSync(root, { recursive: true }); } catch { continue; }
      for (const name of names) {
        if (!String(name).endsWith(".jsonl")) continue;
        const path = join(root, String(name));
        let st;
        try { st = statSync(path); } catch { continue; }
        if (st.mtimeMs < since) { files.delete(path); continue; }
        let f = files.get(path);
        if (!f || st.size < f.offset) files.set(path, (f = { offset: 0, partial: "", recentIds: [], minutes: new Map() }));
        if (st.size > f.offset) readFrom(path, f, st.size);
        for (const m of f.minutes.keys()) if (m < oldestMinute) f.minutes.delete(m);
      }
    }
  }

  function unitsBetween(fromMs, toMs) {
    const from = Math.floor(fromMs / 60_000), to = Math.floor(toMs / 60_000);
    let sum = 0;
    for (const f of files.values()) for (const [m, u] of f.minutes) if (m >= from && m <= to) sum += u;
    return sum;
  }

  return { refresh, unitsBetween };
}

/**
 * Each entry's windows gain `jobShare` (0 to 1, of what the account spent in that window up to the
 * job's end) and `jobPoints` (that share of the reading). `ledger` is every runner entry, the job's
 * own included. An entry that already carries them, or has no reading, is left as it is.
 */
export function withShares(entries, { ledger = entries, index } = {}) {
  let isRefreshed = false;
  return entries.map((e) => {
    if (!e.limits || !e.hasUsage) return e;
    const limits = { ...e.limits };
    for (const key of Object.keys(WINDOW_MS)) {
      const w = limits[key];
      if (!w || w.jobShare !== undefined || w.end === null || !w.resetsAt) continue;
      if (!isRefreshed) { index.refresh(); isRefreshed = true; }
      const toMs = Date.parse(e.at), fromMs = Date.parse(w.resetsAt) - WINDOW_MS[key];
      const runnerUnits = ledger.reduce((sum, r) => { const at = Date.parse(r.at); return at >= fromMs && at <= toMs && r.hasUsage ? sum + ledgerUnits(r) : sum; }, 0);
      const accountUnits = index.unitsBetween(fromMs, toMs) + runnerUnits;
      const jobShare = accountUnits > 0 ? Math.min(1, ledgerUnits(e) / accountUnits) : null;
      limits[key] = { ...w, jobShare, jobPoints: jobShare === null ? null : Math.round(jobShare * w.end * 100) / 100 };
    }
    return { ...e, limits };
  });
}
