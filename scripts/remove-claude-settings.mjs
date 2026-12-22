// Takes out of Claude Code's settings.json what Claudar put there: the status line, and the question hook of an older install.
import { existsSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { withoutQuestionHook } from '../server/question-hook.mjs';
import { defaultStateDir } from '../server/state.mjs';
import { CLAUDAR_STATUSLINE } from '../server/statusbar-settings.mjs';

const settingsPath = join(process.env.CLAUDE_HOME || join(homedir(), '.claude'), 'settings.json');
if (!existsSync(settingsPath)) process.exit(0);

let settings;
try { settings = JSON.parse(readFileSync(settingsPath, 'utf8')); } catch { process.exit(1); }

const removed = [];
const cleaned = withoutQuestionHook(settings);
if (cleaned !== settings) {
  settings = cleaned;
  removed.push('question hook removed from settings.json');
}

if (settings?.statusLine?.command === CLAUDAR_STATUSLINE) {
  let previous;
  try { previous = JSON.parse(readFileSync(join(defaultStateDir(), 'statusbar.json'), 'utf8')).previous; } catch {}
  if (previous) settings.statusLine = previous; else delete settings.statusLine;
  removed.push(previous ? 'status line restored in settings.json' : 'status line removed from settings.json');
}

if (removed.length) {
  const target = realpathSync(settingsPath);
  writeFileSync(`${target}.tmp`, `${JSON.stringify(settings, null, 2)}\n`, { mode: statSync(target).mode & 0o777 });
  renameSync(`${target}.tmp`, target);
  console.log(removed.join('\n'));
}
