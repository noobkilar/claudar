#!/usr/bin/env node
// PreToolUse (Bash): refuses a branch created from an integration branch without --no-track.
// Such a branch tracks main: a bare `git push` then lands on main, and a merge meant to stay
// current can fast-forward main onto unreviewed work.
import { readFileSync } from 'node:fs';

const integration = new RegExp(`^origin/(${process.env.CLAUDAR_INTEGRATION_BRANCHES || 'main|master|develop|[^\\s]*/root'})$`);

let command = '';
try {
  command = JSON.parse(readFileSync(0, 'utf8')).tool_input?.command ?? '';
} catch {
  process.exit(0);
}

const tokensOf = segment => segment.trim().split(/\s+/).filter(Boolean).map(t => t.replace(/^["']|["']$/g, ''));

function createsTrackingBranch(tokens) {
  const git = tokens.indexOf('git');
  if (git < 0) return false;
  const [sub, ...args] = tokens.slice(git + 1);
  if (args.includes('--no-track') || !args.some(a => integration.test(a))) return false;
  if (sub === 'switch') return args.some(a => ['-c', '-C', '--create', '--force-create'].includes(a) || /^--(force-)?create=/.test(a));
  if (sub === 'checkout') return args.some(a => a === '-b' || a === '-B');
  if (sub === 'worktree') return args[0] === 'add' && args.some(a => a === '-b' || a === '-B');
  if (sub === 'branch') {
    const isListOrEdit = args.some(a => /^(-d|-D|-m|-M|-c|-C|-a|-r|-l|-v|--list|--delete|--move|--copy|--set-upstream-to|-u|--unset-upstream)$/.test(a) || /^--set-upstream-to=/.test(a));
    return !isListOrEdit && args.filter(a => !a.startsWith('-')).length >= 2;
  }
  return false;
}

const segments = command.split(/&&|\|\||[;|\n]/);
if (segments.some(segment => createsTrackingBranch(tokensOf(segment)))) {
  process.stderr.write(
    'Never create a branch that tracks an integration branch: a bare push would land on it. ' +
    'Use `git switch --no-track -c <branch> origin/<base>`, then `git push -u origin <branch>` on the first push.\n');
  process.exit(2);
}
