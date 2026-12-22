import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { statusDir } from './limits.mjs';

const SESSION_ID = /^[0-9a-f-]{36}$/;

// The user's own status line, rendered on the input Claude Code last gave it for that session: the
// same bar as in the terminal, for no token.
export function renderStatusLine(sessionId, { dir = statusDir(), script = join(process.env.CLAUDE_HOME || join(homedir(), '.claude'), 'statusline.sh') } = {}) {
  const input = join(dir, `${sessionId}.input.json`);
  if (!SESSION_ID.test(sessionId) || !existsSync(input) || !existsSync(script)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const child = execFile('bash', [script], { timeout: 5000, env: { ...process.env, COLUMNS: '200', CLAUDAR_STATUSLINE_REPLAY: '1' } }, (err, stdout) => resolve(err ? null : stdout.replace(/\n+$/, '')));
    child.stdin.end(readFileSync(input));
  });
}
