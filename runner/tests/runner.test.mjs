import './tmp.mjs';
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRunner, bridgeAddress, checkoutsUnder, defaultWorkspaceRoot } from "../server.mjs";
import { createJobs } from "../lib/jobs.mjs";
import { withWorktree } from "../lib/worktree.mjs";
import { runClaude } from "../lib/claude.mjs";
import { ledgerEntry, limitsOf, spanLimits, summarize } from "../lib/usage.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const STUB = join(here, "stub-claude.sh");

function fixtureRepo() {
  const root = mkdtempSync(join(tmpdir(), "runner-root-"));
  const repo = join(root, "spa");
  execFileSync("git", ["init", "-q", repo]);
  writeFileSync(join(repo, "a.txt"), "a");
  execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", "add", "."]);
  execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init"]);
  return { root, repo, sha: execFileSync("git", ["-C", repo, "rev-parse", "HEAD"]).toString().trim() };
}

async function listening(server) {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

const waitFor = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("timeout"); await new Promise((r) => setTimeout(r, 20)); }
};

test("bridgeAddress takes docker0's IPv4 and falls back to the default bridge", () => {
  assert.equal(bridgeAddress({ docker0: [{ family: "IPv6", address: "fe80::1" }, { family: "IPv4", address: "172.18.0.1" }] }), "172.18.0.1");
  assert.equal(bridgeAddress({}), "172.17.0.1");
});

test("the default workspace is the folder holding the release-board clone", () => {
  assert.equal(defaultWorkspaceRoot("/home/dev/Dev/release-board/runner"), "/home/dev/Dev");
});

test("healthz reports the workspace root and whether it exists", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "runner-ws-"));
  for (const [root, isRootFound] of [[workspace, true], [join(workspace, "missing"), false]]) {
    const { base, close } = await listening(createRunner({ token: "t", root, run: async () => ({}) }));
    try {
      const health = await (await fetch(`${base}/healthz`, { headers: { authorization: "Bearer t" } })).json();
      assert.deepEqual([health.root, health.isRootFound], [root, isRootFound]);
    } finally { await close(); }
  }
});

test("refuses a request without the right token", async () => {
  const { base, close } = await listening(createRunner({ token: "secret", run: async () => ({}) }));
  try {
    assert.equal((await fetch(`${base}/healthz`)).status, 401);
    assert.equal((await fetch(`${base}/healthz`, { headers: { authorization: "Bearer nope" } })).status, 401);
    assert.equal((await fetch(`${base}/healthz`, { headers: { authorization: "Bearer secret" } })).status, 200);
  } finally { await close(); }
});

test("passes the caller's model to claude, none by default, and refuses one it does not know", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "runner-model-"));
  assert.match((await runClaude({ cwd, prompt: "hello", bin: STUB, model: "haiku" })).text, /model=haiku$/);
  assert.match((await runClaude({ cwd, prompt: "hello", bin: STUB })).text, /model=$/);
  const seen = [];
  const { base, close } = await listening(createRunner({ token: "t", run: async (req) => { seen.push(req.model); return { text: "ok" }; } }));
  const post = (model) => fetch(`${base}/jobs`, { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ repo: "spa", prompt: "x", model }) });
  try {
    assert.equal((await post("claude-opus-5-5; rm -rf /")).status, 422);
    assert.equal((await post("sonnet")).status, 202);
    await waitFor(async () => seen.length === 1);
    assert.deepEqual(seen, ["sonnet"]);
  } finally { await close(); }
});

test("refuses a caller's tool list", async () => {
  const { base, close } = await listening(createRunner({ token: "t", run: async () => ({}) }));
  try {
    const res = await fetch(`${base}/jobs`, { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ repo: "spa", prompt: "x", allowedTools: ["Edit"] }) });
    assert.equal(res.status, 422);
  } finally { await close(); }
});

test("queues a second job behind the first, and runs them in order", async () => {
  const order = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const jobs = createJobs({ file: null, run: async (req) => { order.push(req.n); if (req.n === 1) await gate; return { text: String(req.n) }; } });
  const a = jobs.add({ n: 1 }), b = jobs.add({ n: 2 });
  assert.equal(b.position, 1);
  await waitFor(() => jobs.get(a.id).status === "running");
  assert.equal(jobs.get(b.id).status, "queued");
  release();
  await waitFor(() => jobs.get(b.id).status === "done");
  assert.deepEqual(order, [1, 2]);
});

test("a job running when the runner died comes back failed, never rerun", () => {
  const dir = mkdtempSync(join(tmpdir(), "jobs-"));
  const file = join(dir, "jobs.json");
  writeFileSync(file, JSON.stringify([{ id: "j_1", status: "running", request: {} }]));
  let isRun = false;
  const jobs = createJobs({ file, run: async () => { isRun = true; } });
  assert.equal(jobs.get("j_1").status, "failed");
  assert.equal(isRun, false);
});

test("runs Claude in a detached worktree of the SHA and removes it afterwards", async () => {
  const { root, repo, sha } = fixtureRepo();
  let seen;
  const result = await withWorktree({ root, repo: "spa", sha }, async (cwd) => { seen = cwd; return runClaude({ cwd, prompt: "hello", bin: STUB }); });
  assert.match(result.text, /cwd=.*claude-runner-.*spa/);
  assert.match(result.text, /tools=Read Grep Glob/);
  assert.match(result.text, /mode=dontAsk denied=Edit Write/);
  assert.equal(result.turns, 3);
  assert.equal(existsSync(seen), false);
  assert.equal(execFileSync("git", ["-C", repo, "worktree", "list"]).toString().trim().split("\n").length, 1);
});

test("cleans the worktree when Claude fails", async () => {
  const { root, repo, sha } = fixtureRepo();
  let seen;
  await assert.rejects(withWorktree({ root, repo: "spa", sha }, (cwd) => { seen = cwd; return runClaude({ cwd, prompt: "FAIL", bin: STUB }); }), /stub failure/);
  assert.equal(existsSync(seen), false);
  assert.equal(execFileSync("git", ["-C", repo, "worktree", "list"]).toString().trim().split("\n").length, 1);
});

test("refuses a repo name that leaves the root", async () => {
  await assert.rejects(withWorktree({ root: "/tmp", repo: "../etc", sha: null }, async () => {}), /refusé/);
});

test("times out a run that takes too long", async () => {
  const { repo } = fixtureRepo();
  await assert.rejects(runClaude({ cwd: repo, prompt: "SLOW", bin: STUB, timeoutMs: 200 }), /n'a pas répondu/);
});

test("end to end: POST /jobs then poll GET /jobs/:id", async () => {
  const { root, sha } = fixtureRepo();
  const { base, close } = await listening(createRunner({ token: "t", root, jobsFile: null, claudeBin: STUB }));
  const auth = { authorization: "Bearer t" };
  try {
    const posted = await (await fetch(`${base}/jobs`, { method: "POST", headers: auth, body: JSON.stringify({ caller: "test", repo: "spa", sha, prompt: "hi" }) })).json();
    assert.match(posted.id, /^j_/);
    const done = await waitFor(async () => { const j = await (await fetch(`${base}/jobs/${posted.id}`, { headers: auth })).json(); return j.status === "done" || j.status === "failed" ? j : null; });
    assert.equal(done.status, "done", done.error);
    assert.equal(done.request, undefined);
    assert.equal(readdirSync(tmpdir()).filter((d) => d.startsWith("claude-runner-") && existsSync(join(tmpdir(), d, "spa"))).length, 0);
  } finally { await close(); }
});

test("runClaude returns the run's tokens and cost", async () => {
  const { repo } = fixtureRepo();
  const out = await runClaude({ cwd: repo, prompt: "hello", bin: STUB });
  assert.deepEqual(out.usage, { models: ["claude-opus-5-5"], inputTokens: 5, outputTokens: 7, cacheReadTokens: 100, cacheWriteTokens: 50, costUsd: 0.25 });
});

test("runClaude reads the stream: the account's windows from the first to the last rate_limit_event", async () => {
  const { repo } = fixtureRepo();
  const out = await runClaude({ cwd: repo, prompt: "hello", bin: STUB });
  assert.deepEqual(out.limits, {
    fiveHour: { start: 11, end: 14, resetsAt: "2026-12-09T02:00:00.000Z" },
    sevenDay: { start: 18, end: 19, resetsAt: "2026-12-14T14:00:00.000Z" },
  });
  await assert.rejects(runClaude({ cwd: repo, prompt: "GARBLED", bin: STUB }), /Réponse illisible/);
  assert.equal(limitsOf([]), null);
  assert.deepEqual(limitsOf([{ unifiedWindows: { seven_day: { utilization: 0.5 } } }]), { fiveHour: null, sevenDay: { start: 50, end: 50, resetsAt: null } });
});

test("an agent job reads the windows from its own run to a Haiku probe after it, and the probe lands in the ledger", async () => {
  const { root, sha } = fixtureRepo();
  const dir = mkdtempSync(join(tmpdir(), "runner-probe-"));
  const usageFile = join(dir, "usage.jsonl");
  const { base, close } = await listening(createRunner({ token: "t", root, jobsFile: null, usageFile, claudeBin: STUB }));
  const auth = { authorization: "Bearer t" };
  try {
    const { id } = await (await fetch(`${base}/jobs`, { method: "POST", headers: auth, body: JSON.stringify({ repo: "spa", sha, prompt: "hi", purpose: "analysis:p" }) })).json();
    const done = await waitFor(async () => { const j = await (await fetch(`${base}/jobs/${id}`, { headers: auth })).json(); return j.status === "done" && j; });
    assert.equal(done.result.limits.fiveHour.start, 11);
    const rows = await waitFor(async () => { const r = await (await fetch(`${base}/usage/entries`, { headers: auth })).json(); return r.entries.length === 2 && r.entries; });
    assert.deepEqual(rows.map((e) => e.purpose), ["probe:limits", "analysis:p"]);
    assert.match(rows[0].jobId, /^p_/);
  } finally { await close(); }
  assert.deepEqual(spanLimits({ fiveHour: { start: 10, end: 10, resetsAt: "a" }, sevenDay: null }, { fiveHour: { start: 12, end: 12, resetsAt: "b" }, sevenDay: { start: 30, end: 30, resetsAt: "c" } }),
    { fiveHour: { start: 10, end: 12, resetsAt: "b" }, sevenDay: { start: 30, end: 30, resetsAt: "c" } });
  assert.equal(spanLimits(null, null), null);
});

test("the ledger keeps the windows of a run, failed ones included", () => {
  const limits = { fiveHour: { start: 1, end: 2, resetsAt: null }, sevenDay: null };
  assert.deepEqual(ledgerEntry({ id: "j", status: "done", result: { limits } }).limits, limits);
  assert.deepEqual(ledgerEntry({ id: "j", status: "failed", limits }).limits, limits);
  assert.equal(ledgerEntry({ id: "j", status: "done", result: {} }).limits, null);
  const row = (fiveHour, sevenDay) => ({ at: "2026-12-08T10:00:00Z", status: "done", inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, limits: { fiveHour, sevenDay } });
  // The second job's 5-hour window reset mid-run (80 → 2): it counts nothing, never a negative.
  const total = summarize([row({ start: 10, end: 13 }, { start: 20, end: 21 }), row({ start: 80, end: 2 }, { start: 21, end: 21 }), { ...row(null, null), limits: null }]).total;
  assert.deepEqual([total.measured, total.fiveHourPoints, total.sevenDayPoints], [2, 3, 1]);
});

test("every finished job lands in the usage ledger, and /usage sums it by purpose family", async () => {
  const dir = mkdtempSync(join(tmpdir(), "runner-usage-"));
  const usageFile = join(dir, "usage.jsonl");
  const usage = { models: ["m"], inputTokens: 1, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4, costUsd: 0.5 };
  const run = async (req) => { if (req.prompt === "FAIL") throw Object.assign(new Error("boom"), { usage }); return { text: "ok", turns: 2, durationMs: 9, usage }; };
  const { base, close } = await listening(createRunner({ token: "t", run, usageFile }));
  const post = (purpose, prompt = "x") => fetch(`${base}/jobs`, { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ repo: "spa", prompt, caller: "release-board", purpose }) });
  try {
    await post("analysis:p1"); await post("analysis:p2"); await post("tests-translation:en", "FAIL");
    const sum = await waitFor(async () => { const s = await (await fetch(`${base}/usage`, { headers: { authorization: "Bearer t" } })).json(); return s.total.jobs === 3 && s; });
    assert.equal(sum.byPurpose.analysis.jobs, 2);
    assert.equal(sum.byPurpose.analysis.tokens, 20);
    assert.equal(sum.byPurpose["tests-translation"].failed, 1);
    assert.equal(sum.byPurpose["tests-translation"].costUsd, 0.5);
    assert.equal(sum.total.costUsd, 1.5);
  } finally { await close(); }
});

test("the ledger keeps what the job worked on, and /usage/entries returns the rows of a period", async () => {
  const dir = mkdtempSync(join(tmpdir(), "runner-entries-"));
  const usageFile = join(dir, "usage.jsonl");
  const usage = { models: ["m"], inputTokens: 1, outputTokens: 1, cacheReadTokens: 1, cacheWriteTokens: 1, costUsd: 0.1 };
  const { base, close } = await listening(createRunner({ token: "t", run: async () => ({ text: "ok", turns: 1, durationMs: 1, usage }), usageFile }));
  const auth = { authorization: "Bearer t" };
  try {
    await fetch(`${base}/jobs`, { method: "POST", headers: auth, body: JSON.stringify({ repo: "spa", prompt: "x", purpose: "analysis:p", ref: "spa!12", refUrl: "https://gitlab.com/acme/product/spa/-/merge_requests/12" }) });
    await fetch(`${base}/jobs`, { method: "POST", headers: auth, body: JSON.stringify({ repo: "spa", prompt: "x", ref: "api!3", refUrl: "javascript:alert(1)" }) });
    const today = new Date().toISOString().slice(0, 10);
    const got = await waitFor(async () => { const r = await (await fetch(`${base}/usage/entries?since=${today}&until=${today}`, { headers: auth })).json(); return r.entries.length === 2 && r; });
    assert.deepEqual(got.entries.map((e) => [e.ref, e.refUrl]), [["spa!12", "https://gitlab.com/acme/product/spa/-/merge_requests/12"], ["api!3", null]]);
    assert.equal((await (await fetch(`${base}/usage/entries?until=2000-01-01`, { headers: auth })).json()).entries.length, 0);
    assert.equal((await (await fetch(`${base}/usage?since=2999-01-01`, { headers: auth })).json()).total.jobs, 0);
  } finally { await close(); }
});

test("a text run has no tool, a one-line system prompt, and the clean config", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "runner-text-"));
  const out = await runClaude({ cwd, prompt: "hello", bin: STUB, mode: "text", configDir: "/tmp/clean-cfg" });
  assert.match(out.text, /tools= /);
  assert.match(out.text, /config=\/tmp\/clean-cfg sys=1/);
  const agent = await runClaude({ cwd, prompt: "hello", bin: STUB });
  assert.match(agent.text, /tools=Read Grep/);
  assert.match(agent.text, /sys=0/);
});

test("the clean config links the workstation's credentials, relinks a replaced file, and drops the link with an OAuth token", async () => {
  const { ensureCleanConfig } = await import("../lib/clean-config.mjs");
  const { lstatSync, mkdirSync, readlinkSync, rmSync: rm } = await import("node:fs");
  const home = mkdtempSync(join(tmpdir(), "runner-home-"));
  mkdirSync(join(home, ".claude"));
  writeFileSync(join(home, ".claude", ".credentials.json"), "{}");
  const dir = join(home, "clean");
  ensureCleanConfig(dir, { home, env: {} });
  assert.equal(readlinkSync(join(dir, ".credentials.json")), join(home, ".claude", ".credentials.json"));
  rm(join(dir, ".credentials.json"));
  writeFileSync(join(dir, ".credentials.json"), "{\"rotated\":true}");
  ensureCleanConfig(dir, { home, env: {} });
  assert.equal(lstatSync(join(dir, ".credentials.json")).isSymbolicLink(), true);
  ensureCleanConfig(dir, { home, env: { CLAUDE_CODE_OAUTH_TOKEN: "x" } });
  assert.equal(existsSync(join(dir, ".credentials.json")), false);
  assert.equal(existsSync(join(home, ".claude", ".credentials.json")), true);
  const other = join(home, "token-only");
  ensureCleanConfig(other, { home, env: { CLAUDE_CODE_OAUTH_TOKEN: "x" } });
  assert.equal(existsSync(join(other, ".credentials.json")), false);
});

test("a text job needs no repo", async () => {
  const seen = [];
  const { base, close } = await listening(createRunner({ token: "t", run: async (req) => { seen.push(req); return { text: "ok" }; } }));
  try {
    const res = await fetch(`${base}/jobs`, { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ mode: "text", prompt: "x" }) });
    assert.equal(res.status, 202);
    const agent = await fetch(`${base}/jobs`, { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ prompt: "x" }) });
    assert.equal(agent.status, 422);
    await waitFor(() => seen.length === 1);
    assert.equal(seen[0].mode, "text");
    assert.equal(seen[0].repo, null);
  } finally { await close(); }
});

test("a stripped worktree has no repo Claude layer, and the checkout keeps its own", async () => {
  const { root, repo, sha } = fixtureRepo();
  writeFileSync(join(repo, "CLAUDE.md"), "rules");
  execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", "add", "."]);
  execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "layer"]);
  const head = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"]).toString().trim();
  const seen = await withWorktree({ root, repo: "spa", sha: head, isStripped: true }, (cwd) => ({ hasLayer: existsSync(join(cwd, "CLAUDE.md")), hasCode: existsSync(join(cwd, "a.txt")) }));
  assert.deepEqual(seen, { hasLayer: false, hasCode: true });
  assert.equal(existsSync(join(repo, "CLAUDE.md")), true);
  assert.ok(sha);
});

test("the runner lists the git checkouts under its root, and nothing for a missing root", () => {
  const root = mkdtempSync(join(tmpdir(), "runner-root-"));
  mkdirSync(join(root, "api", ".git"), { recursive: true });
  mkdirSync(join(root, "notes"));
  assert.deepEqual(checkoutsUnder(root), ["api"]);
  assert.deepEqual(checkoutsUnder(join(root, "nope")), []);
});
