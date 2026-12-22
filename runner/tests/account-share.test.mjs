import './tmp.mjs';
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTranscriptIndex, ledgerUnits, modelWeight, weightedTokens, withShares } from "../lib/account-share.mjs";

const line = (at, id, usage, model = "claude-opus-5-5") => JSON.stringify({ type: "assistant", requestId: `r${id}`, timestamp: at, message: { id: `m${id}`, model, usage } }) + "\n";

function transcripts() {
  const root = mkdtempSync(join(tmpdir(), "share-"));
  mkdirSync(join(root, "proj", "session", "subagents"), { recursive: true });
  const main = join(root, "proj", "a.jsonl");
  // The same message twice (one line per content block): counted once.
  writeFileSync(main, line("2026-12-09T15:10:00Z", 1, { input_tokens: 1000 }) + line("2026-12-09T15:10:00Z", 1, { input_tokens: 1000 }));
  writeFileSync(join(root, "proj", "session", "subagents", "b.jsonl"), line("2026-12-09T15:20:00Z", 2, { output_tokens: 200 }, "claude-haiku-5-5") + "{not json\n");
  // Before the window: ignored.
  appendFileSync(main, line("2026-12-09T09:00:00Z", 3, { input_tokens: 99999 }));
  return { root, main };
}

const now = () => Date.parse("2026-12-09T16:00:00Z");

test("weights follow list-price ratios between token kinds and models", () => {
  assert.equal(modelWeight("claude-opus-5-5"), 5);
  assert.equal(modelWeight("claude-sonnet-5-5"), 3);
  assert.equal(modelWeight("claude-haiku-5-5"), 1);
  assert.equal(weightedTokens({ input: 10, output: 2, cacheWrite5m: 8, cacheWrite1h: 5, cacheRead: 100 }, "haiku"), 10 + 10 + 10 + 10 + 10);
});

test("the index sums each message once per minute, subagents included, and reads only what was appended", () => {
  const { root, main } = transcripts();
  const index = createTranscriptIndex({ roots: [root], now });
  index.refresh();
  const from = Date.parse("2026-12-09T15:00:00Z"), to = Date.parse("2026-12-09T16:00:00Z");
  assert.equal(index.unitsBetween(from, to), 5 * 1000 + 1 * 5 * 200);
  appendFileSync(main, line("2026-12-09T15:30:00Z", 4, { input_tokens: 10 }));
  index.refresh();
  assert.equal(index.unitsBetween(from, to), 5 * 1000 + 1000 + 50);
});

test("a job's share is its units over the account's in the window up to its end, runner jobs included", () => {
  const { root } = transcripts();
  const index = createTranscriptIndex({ roots: [root], now });
  const job = { at: "2026-12-09T15:40:00Z", hasUsage: true, models: ["claude-opus-5-5"], inputTokens: 1000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0,
    limits: { fiveHour: { start: 40, end: 40, resetsAt: "2026-12-09T20:00:00.000Z" }, sevenDay: null } };
  const before = { ...job, at: "2026-12-09T14:00:00Z", limits: null };
  // Window 15:00 to 20:00: transcripts 6000 units, the job 5000; the 14:00 job is outside it.
  const [out] = withShares([job], { ledger: [before, job], index });
  assert.equal(out.limits.fiveHour.jobShare, 5000 / 11000);
  assert.equal(out.limits.fiveHour.jobPoints, Math.round((5000 / 11000) * 40 * 100) / 100);
  assert.equal(out.limits.sevenDay, null);
  assert.equal(withShares([out], { index })[0].limits.fiveHour.jobShare, out.limits.fiveHour.jobShare);
  assert.equal(ledgerUnits({ models: ["claude-haiku-5-5"], inputTokens: 1, outputTokens: 1, cacheReadTokens: 10, cacheWriteTokens: 4 }), 1 + 5 + 1 + 5);
});
