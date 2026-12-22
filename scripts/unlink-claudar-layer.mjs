import { lstatSync, readdirSync, readlinkSync, realpathSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Claudar's rules and skills used to be linked into ~/.claude; they now come with the launch line.
// Only a link pointing into this copy's rules/ or skills/ is one install.sh made.
export function unlinkClaudarLayer({ repo, claude }) {
  const removed = [];
  for (const [kind, folder] of [['rule', 'rules'], ['skill', 'skills']]) {
    let names;
    try { names = readdirSync(join(claude, folder)); } catch { continue; }
    for (const name of names) {
      const path = join(claude, folder, name);
      if (!lstatSync(path).isSymbolicLink() || !readlinkSync(path).startsWith(`${join(repo, folder)}/`)) continue;
      unlinkSync(path);
      removed.push(`${kind} ${name}`);
    }
  }
  return removed;
}

// The repo is given as install.sh spells it: that spelling is what its links hold.
if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = process.argv[2];
  const claude = process.env.CLAUDE_HOME || join(homedir(), '.claude');
  for (const what of unlinkClaudarLayer({ repo, claude })) console.log(what);
}
