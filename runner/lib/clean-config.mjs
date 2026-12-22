// A Claude config directory with nothing in it but the login: no rules, hooks, skills, plugins or
// user CLAUDE.md. A run started from the workstation's own config reloads that whole layer, about
// 50k tokens before reading a line; from this one, about 18k with the read-only tools, under 1k
// without tools.
import { existsSync, lstatSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";

// With CLAUDE_CODE_OAUTH_TOKEN (a `claude setup-token` token) Claude needs no credentials file, and
// a link left from before the token is removed so no job can reach the developer's own login.
// Without it the clean directory points at the workstation's own file, so a refreshed token lands
// where the developer's sessions read it.
export function ensureCleanConfig(dir, { home, env = process.env } = {}) {
  mkdirSync(dir, { recursive: true });
  const link = join(dir, ".credentials.json"), target = join(home, ".claude", ".credentials.json");
  if (env.CLAUDE_CODE_OAUTH_TOKEN) {
    rmSync(link, { force: true });
    return dir;
  }
  let stat = null;
  try { stat = lstatSync(link); } catch { /* absent */ }
  if (stat && !stat.isSymbolicLink()) {
    console.error(`claude-runner: ${link} was replaced by a file, linking it back to ${target}`);
    rmSync(link, { force: true });
    stat = null;
  }
  if (!stat && existsSync(target)) symlinkSync(target, link);
  return dir;
}
