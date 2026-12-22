// Claudar's own claude-runner.
// claude-runner: runs the developer's own Claude Code on request from a local board container.
// Listens on the Docker bridge address (127.0.0.1 without Docker), behind a bearer token, one job at a time.
import { createServer } from "node:http";
import { networkInterfaces, homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { createJobs } from "./lib/jobs.mjs";
import { withWorktree } from "./lib/worktree.mjs";
import { MODELS, runClaude } from "./lib/claude.mjs";
import { ensureCleanConfig } from "./lib/clean-config.mjs";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { appendLedger, between, ledgerEntry, readLedger, spanLimits, summarize } from "./lib/usage.mjs";
import { createTranscriptIndex, withShares } from "./lib/account-share.mjs";

const MAX_BODY_BYTES = 2 << 20;
const MAX_TURNS_CEILING = 80;
const TIMEOUT_CEILING_MS = 30 * 60_000;

export function bridgeAddress(interfaces = networkInterfaces()) {
  const v4 = (interfaces.docker0 || []).find((a) => a.family === "IPv4" || a.family === 4);
  return v4?.address || "172.17.0.1";
}

// The folder two levels above the runner: by default, where the repos it may read sit side by side.
export function defaultWorkspaceRoot(serverDir = dirname(fileURLToPath(import.meta.url))) {
  return resolve(serverDir, "..", "..");
}

export const isWorkspaceRoot = (root) => Boolean(root) && existsSync(root);

/** The repos a job can check out: a board sends the diff in the prompt for any other. */
export function checkoutsUnder(root) {
  try { return readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(root, d.name, ".git"))).map((d) => d.name).sort(); } catch { return []; }
}

const sameToken = (given, expected) => {
  const a = Buffer.from(given || ""), b = Buffer.from(expected || "");
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
};

function claudeHealth(bin) {
  return new Promise((resolve) => execFile(bin, ["--version"], { timeout: 10_000 }, (err, stdout) =>
    resolve(err ? { isClaudeFound: false, claudeVersion: null } : { isClaudeFound: true, claudeVersion: stdout.trim() })));
}

const PROBE_PROMPT = "Reply with the single word: ok";

export function createRunner({ token, root, jobsFile, usageFile, transcriptRoots = [], cleanConfigDir = null, claudeBin = process.env.CLAUDE_RUNNER_CLAUDE || "claude", run } = {}) {
  if (!token) throw new Error("CLAUDE_RUNNER_TOKEN manquant : lance scripts/claude-runner/install.sh");
  const index = createTranscriptIndex({ roots: transcriptRoots });
  const ledgerWithShares = (period) => { const all = readLedger(usageFile); return withShares(between(all, period), { ledger: all, index }); };
  const appendWithShare = (entry) => appendLedger(usageFile, withShares([entry], { ledger: [...readLedger(usageFile), entry], index })[0]);
  const jobs = createJobs({
    file: jobsFile,
    onFinished: (job) => appendWithShare(ledgerEntry(job)),
    run: run || (async (req) => {
      const configDir = cleanConfigDir && ensureCleanConfig(cleanConfigDir, { home: homedir() });
      const claude = (cwd, over = {}) => runClaude({ cwd, prompt: req.prompt, maxTurns: req.maxTurns, timeoutMs: req.timeoutMs, mode: req.mode, model: req.model, configDir, bin: claudeBin, ...over });
      // A text job reads no repo: an empty directory keeps any CLAUDE.md out of its context.
      const inEmptyDir = (fn) => {
        const cwd = mkdtempSync(join(tmpdir(), "claude-runner-text-"));
        return fn(cwd).finally(() => rmSync(cwd, { recursive: true, force: true }));
      };
      if (req.mode === "text") return inEmptyDir((cwd) => claude(cwd));
      const ended = await withWorktree({ root, repo: req.repo, sha: req.sha, isStripped: Boolean(configDir) }, (cwd) => claude(cwd))
        .then((result) => ({ result }), (error) => ({ error }));
      // Claude Code reports the account's windows once per run, after its first call: that is the
      // start. One tool-less Haiku turn after the job reads the end.
      const probe = await inEmptyDir((cwd) => claude(cwd, { prompt: PROBE_PROMPT, mode: "text", model: "haiku", maxTurns: 1, timeoutMs: 60_000 }))
        .then((result) => ({ result }), (error) => ({ error }));
      appendWithShare(ledgerEntry({ id: `p_${randomUUID()}`, caller: "claude-runner", status: probe.error ? "failed" : "done", endedAt: new Date().toISOString(), request: { purpose: "probe:limits" }, result: probe.result, usage: probe.error?.usage, limits: probe.error?.limits }));
      const limits = spanLimits(ended.result?.limits ?? ended.error?.limits, probe.result?.limits ?? probe.error?.limits);
      if (ended.error) throw Object.assign(ended.error, { limits });
      return { ...ended.result, limits };
    }),
  });

  const send = (res, status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://runner");
    if (!sameToken((req.headers.authorization || "").replace(/^Bearer\s+/i, ""), token)) return send(res, 401, { error: "Jeton absent ou invalide" });
    if (req.method === "GET" && url.pathname === "/healthz") return send(res, 200, { isOk: true, ...(await claudeHealth(claudeBin)), login: process.env.CLAUDE_CODE_OAUTH_TOKEN ? "token" : "session", root: root || null, isRootFound: isWorkspaceRoot(root), repos: checkoutsUnder(root), queued: jobs.list().filter((j) => j.status === "queued").length });
    const period = { since: url.searchParams.get("since"), until: url.searchParams.get("until") };
    if (req.method === "GET" && url.pathname === "/usage") return send(res, 200, summarize(ledgerWithShares({}), period));
    if (req.method === "GET" && url.pathname === "/usage/entries") return send(res, 200, { ...period, entries: ledgerWithShares(period) });
    if (req.method === "GET" && url.pathname.startsWith("/jobs/")) {
      const job = jobs.get(decodeURIComponent(url.pathname.slice(6)));
      return job ? send(res, 200, job) : send(res, 404, { error: "Job inconnu" });
    }
    if (req.method === "POST" && url.pathname === "/jobs") {
      let raw = "";
      for await (const chunk of req) { raw += chunk; if (raw.length > MAX_BODY_BYTES) return send(res, 413, { error: "Requête trop grosse" }); }
      let body;
      try { body = JSON.parse(raw); } catch { return send(res, 400, { error: "JSON invalide" }); }
      const mode = body.mode === "text" ? "text" : "agent";
      if ((mode === "agent" && !body.repo) || typeof body.prompt !== "string" || !body.prompt.trim()) return send(res, 422, { error: "repo et prompt sont requis" });
      if (body.allowedTools !== undefined) return send(res, 422, { error: "La liste d'outils appartient au runner, pas à l'appelant" });
      if (body.model !== undefined && !MODELS.includes(body.model)) return send(res, 422, { error: `Modèle inconnu : ${MODELS.join(", ")}` });
      const request = {
        caller: String(body.caller || "inconnu").slice(0, 60),
        purpose: body.purpose ? String(body.purpose).slice(0, 120) : null,
        mode,
        model: body.model || null,
        repo: body.repo ? String(body.repo) : null,
        sha: body.sha ? String(body.sha) : null,
        // What the job worked on, for the usage page: a label and a link, never read by the run.
        ref: body.ref ? String(body.ref).slice(0, 200) : null,
        refUrl: typeof body.refUrl === "string" && /^https:\/\//.test(body.refUrl) ? body.refUrl.slice(0, 500) : null,
        prompt: body.prompt,
        maxTurns: Math.min(Number(body.maxTurns) || 40, MAX_TURNS_CEILING),
        timeoutMs: Math.min(Number(body.timeoutMs) || 600_000, TIMEOUT_CEILING_MS),
      };
      const job = jobs.add(request);
      return send(res, 202, { id: job.id, position: job.position });
    }
    send(res, 404, { error: "Route inconnue" });
  });
  server.warmUp = () => index.refresh();
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const host = process.env.CLAUDE_RUNNER_HOST || bridgeAddress();
  const port = Number(process.env.CLAUDE_RUNNER_PORT || 3017);
  const server = createRunner({
    token: process.env.CLAUDE_RUNNER_TOKEN,
    root: process.env.CLAUDE_RUNNER_ROOT || defaultWorkspaceRoot(),
    jobsFile: process.env.CLAUDE_RUNNER_JOBS || join(homedir(), ".local/state/claudar/runner/jobs.json"),
    usageFile: process.env.CLAUDE_RUNNER_USAGE || join(homedir(), ".local/state/claudar/runner/usage.jsonl"),
    transcriptRoots: [process.env.CLAUDE_RUNNER_TRANSCRIPTS || join(homedir(), ".claude/projects")],
    // CLAUDE_RUNNER_FULL_CONFIG=1 runs with the workstation's whole Claude layer, as before.
    cleanConfigDir: process.env.CLAUDE_RUNNER_FULL_CONFIG === "1" ? null : (process.env.CLAUDE_RUNNER_CONFIG || join(homedir(), ".local/state/claudar/runner/clean-config")),
  });
  server.listen(port, host, () => console.log(`claude-runner écoute sur http://${host}:${port}`));
  // The first read of a week of transcripts takes seconds: done now rather than on the first page load.
  setImmediate(() => server.warmUp());
}
