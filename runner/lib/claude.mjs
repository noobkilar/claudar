// One non-interactive Claude Code run. The tool list belongs to the runner, never to the caller:
// whatever a board asks, Claude can read and search, not edit, commit or push.
import { spawn } from "node:child_process";
import { limitsOf, usageOf } from "./usage.mjs";

export const READ_ONLY_TOOLS = ["Read", "Grep", "Glob", "Bash(graphify:*)", "Bash(git log:*)", "Bash(git show:*)", "Bash(git diff:*)"];
export const DENIED_TOOLS = ["Edit", "Write", "NotebookEdit", "Bash(git push:*)", "Bash(git commit:*)", "Bash(git reset:*)", "Bash(rm:*)"];

// "text" answers from the prompt alone: no tool, a one-line system prompt, one turn.
export const TEXT_SYSTEM_PROMPT = "Follow the instructions in the message exactly and answer with the requested output only.";

// The caller picks the model by alias, so a board can spend Opus where judgment matters and a
// cheaper model where it does not. Anything else is refused at the door.
export const MODELS = ["opus", "sonnet", "haiku"];

export function runClaude({ cwd, prompt, maxTurns = 40, timeoutMs = 600_000, mode = "agent", model = null, configDir = null, bin = process.env.CLAUDE_RUNNER_CLAUDE || "claude" }) {
  return new Promise((resolve, reject) => {
    // dontAsk refuses whatever is not allowed outright, whatever the workstation's default mode
    // (auto would otherwise accept edits); the writes are also denied by name.
    // stream-json rather than json: only the stream carries the rate_limit_event that says how
    // full the account's 5-hour and weekly windows are.
    const common = ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "dontAsk", "--strict-mcp-config", "--no-session-persistence", ...(model ? ["--model", model] : [])];
    const args = mode === "text"
      ? [...common, "--max-turns", "1", "--tools", "", "--system-prompt", TEXT_SYSTEM_PROMPT]
      : [...common, "--max-turns", String(maxTurns), "--allowedTools", READ_ONLY_TOOLS.join(" "), "--disallowedTools", DENIED_TOOLS.join(" ")];
    const env = { ...process.env, ...(configDir ? { CLAUDE_CONFIG_DIR: configDir } : {}) };
    const child = spawn(bin, args, { cwd, stdio: ["pipe", "pipe", "pipe"], env });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error(`Claude n'a pas répondu en ${Math.round(timeoutMs / 60000)} minutes`)); }, timeoutMs);
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => { clearTimeout(timer); reject(new Error(`claude introuvable : ${e.message}`)); });
    child.on("close", (code) => {
      clearTimeout(timer);
      const { result: parsed, limits } = parseStream(out);
      if (!parsed) return reject(Object.assign(new Error(`Réponse illisible de claude (code ${code}) : ${(err || out).trim().slice(-300)}`), { limits }));
      // A failed run can still have spent tokens: the error carries them to the ledger.
      if (parsed.is_error) return reject(Object.assign(new Error(`Claude a échoué : ${String(parsed.result || parsed.subtype).slice(0, 300)}`), { usage: usageOf(parsed), limits }));
      resolve({ text: parsed.result ?? "", turns: parsed.num_turns ?? null, durationMs: parsed.duration_ms ?? null, usage: usageOf(parsed), limits });
    });
    child.stdin.end(prompt);
  });
}

/** One stream-json run: its final `result` line, and the windows of its first and last rate_limit_event. */
export function parseStream(out) {
  let result = null;
  const events = [];
  for (const line of String(out).split("\n")) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.type === "result") result = msg;
    else if (msg.type === "rate_limit_event") events.push(msg.rate_limit_info);
  }
  return { result, limits: limitsOf(events) };
}
