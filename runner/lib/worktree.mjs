// A detached worktree of one commit, in a temp directory, removed afterwards: the developer's
// checkout and branch are never touched while Claude reads.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const git = (cwd, args, timeout = 120_000) => new Promise((resolve, reject) =>
  execFile("git", ["-C", cwd, ...args], { timeout, maxBuffer: 8 << 20 }, (err, stdout, stderr) =>
    err ? reject(new Error(`git ${args[0]} : ${(stderr || err.message).trim().split("\n").pop()}`)) : resolve(stdout.trim())));

export const isSafeRepoName = (repo) => /^[A-Za-z0-9._-]+$/.test(repo) && !repo.startsWith(".");

// The repo's own Claude layer, removed from the throwaway worktree of a clean run: loaded from the
// working directory, it weighs about 50k tokens in spa before Claude reads a line.
const REPO_LAYER = ["CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", ".claude", ".mcp.json"];

export async function withWorktree({ root, repo, sha, isStripped = false }, fn) {
  if (!isSafeRepoName(repo)) throw Object.assign(new Error(`Nom de repo refusé : ${repo}`), { status: 422 });
  const checkout = join(root, repo);
  if (!existsSync(join(checkout, ".git"))) throw Object.assign(new Error(`Repo ${repo} introuvable sous ${root}`), { status: 422 });
  if (!sha) return fn(checkout);
  if (!/^[0-9a-f]{7,40}$/i.test(sha)) throw Object.assign(new Error(`SHA refusé : ${sha}`), { status: 422 });
  const known = await git(checkout, ["cat-file", "-e", `${sha}^{commit}`]).then(() => true, () => false);
  if (!known) await git(checkout, ["fetch", "--quiet", "origin", sha]);
  const dir = join(mkdtempSync(join(tmpdir(), "claude-runner-")), repo);
  await git(checkout, ["worktree", "add", "--detach", "--quiet", dir, sha]);
  try {
    if (isStripped) for (const name of REPO_LAYER) rmSync(join(dir, name), { recursive: true, force: true });
    return await fn(dir);
  } finally {
    await git(checkout, ["worktree", "remove", "--force", dir]).catch(() => rmSync(dir, { recursive: true, force: true }));
    await git(checkout, ["worktree", "prune"]).catch(() => {});
  }
}
