// What the activity hook records: when, which session, which repo and branch, and a ticket key.
// NEVER the prompt, the answer, the command or a comment's text: the hook input carries them, and
// nothing past a ticket key is read from them.
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

export const activityDir = () => process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR || join(homedir(), '.local', 'state', 'claudar', 'journal', 'activity');

const KEY = /[A-Z][A-Z0-9]+-\d+/;
const COMMIT = /\bgit( -C \S+)? (commit|merge)\b/;
const JIRA_WRITE = /^mcp__.*__(createJiraIssue|transitionJiraIssue|addCommentToJiraIssue|addOrEditJiraIssueComment|editJiraIssue|addWorklogToJiraIssue|executeWrite)$/;

const keyIn = (text) => KEY.exec(String(text ?? ''))?.[0] ?? null;
const hashKeyIn = (text) => new RegExp(`#(${KEY.source})`).exec(String(text ?? ''))?.[1] ?? null;
// A placeholder names no work.
const real = (key) => (key && !/-0+$/.test(key) ? key : null);

const quiet = (fn) => {
  try {
    return fn();
  } catch {
    return '';
  }
};

export const localGit = (cwd) => ({
  repo: () => basename(quiet(() => execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()) || cwd || 'unknown'),
  branch: () => quiet(() => execFileSync('git', ['-C', cwd, 'branch', '--show-current'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()),
  lastCommitMessage: () => quiet(() => execFileSync('git', ['-C', cwd, 'log', '-1', '--since=2 minutes ago', '--format=%B'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })),
});

function touchedTicket(input, git) {
  const tool = input.tool_name ?? '';
  if (tool === 'Bash') {
    const command = String(input.tool_input?.command ?? '');
    if (!COMMIT.test(command)) return null;
    // A message passed with -F, or a merge, keeps its ticket in the commit it made.
    const key = real(hashKeyIn(command) ?? hashKeyIn(git.lastCommitMessage()));
    return key && { hint: key, via: 'commit' };
  }
  if (JIRA_WRITE.test(tool)) {
    const argument = input.tool_input?.issueIdOrKey ?? input.tool_input?.inputs?.issueIdOrKey;
    const created = /"key"\s*:\s*"([A-Z][A-Z0-9]+-\d+)"/.exec(JSON.stringify(input.tool_response ?? ''))?.[1];
    const key = real(new RegExp(`^${KEY.source}$`).test(argument ?? '') ? argument : created);
    return key && { hint: key, via: 'jira' };
  }
  return null;
}

export function activityEntry(input, { now = new Date(), git = localGit(input?.cwd || '.') } = {}) {
  const session = input?.session_id;
  const event = input?.hook_event_name;
  if (!session || !['UserPromptSubmit', 'Stop', 'PostToolUse'].includes(event)) return null;
  const touched = event === 'PostToolUse' ? touchedTicket(input, git) : null;
  if (event === 'PostToolUse' && !touched) return null;
  const branch = git.branch();
  const base = { at: now.toISOString().replace(/\.\d{3}Z$/, 'Z'), session, event: touched ? 'TicketHint' : event, repo: git.repo(), branch, ticket: keyIn(branch) };
  if (touched) return { ...base, ...touched };
  const typed = event === 'UserPromptSubmit' ? keyIn(input.prompt) : null;
  return typed ? { ...base, hint: typed, via: 'prompt' } : base;
}
