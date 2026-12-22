#!/usr/bin/env node
// UserPromptSubmit: tells the model, every turn, which language the person writes in. A rule alone
// is read once and loses to long English tool output and compaction summaries.
//
// ~/.config/claudar/response-language pins it (French or English); "auto", or no file, guesses.
// Relayed messages (subagent reports, task notifications) and pasted machine output are English
// whatever the person speaks, so they keep the language remembered for the session.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

let event;
try {
  event = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  process.exit(0);
}

const home = process.env.HOME || homedir();
const configRoot = process.env.XDG_CONFIG_HOME || join(home, '.config');
const stateRoot = process.env.XDG_STATE_HOME || join(home, '.local', 'state');
const session = String(event.session_id ?? '').replace(/[^A-Za-z0-9_-]/g, '');
const stateFile = session ? join(stateRoot, 'claudar', 'response-language', session) : null;

const NAMES = { french: 'French', fr: 'French', 'français': 'French', francais: 'French', english: 'English', en: 'English' };

const read = file => { try { return readFileSync(file, 'utf8').trim(); } catch { return ''; } };

function emit(language) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: {
    hookEventName: 'UserPromptSubmit',
    additionalContext: `Prompt in ${language}: reply in ${language} this turn, progress lines included. Files on disk: English.`,
  } }) + '\n');
  process.exit(0);
}

const pinned = NAMES[read(join(configRoot, 'claudar', 'response-language')).toLowerCase()];
if (pinned) emit(pinned);

const previous = stateFile ? read(stateFile) || null : null;
let text = String(event.prompt ?? '').replace(/<pasted_content[^>]*>[\s\S]*?<\/pasted_content[^>]*>/g, ' ');

if (/<agent-message\b|<task-notification>|\[SYSTEM NOTIFICATION/.test(text)) {
  if (previous) emit(previous);
  process.exit(0);
}

text = text
  .replace(/^.*\b(error|errno|denied|exception|traceback|fatal|warning|sqlstate|stack trace|at line \d+)\b.*$/gim, ' ')
  .replace(/\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|FROM|WHERE|JOIN|GROUP BY|ORDER BY)\b.*$/gm, ' ')
  .replace(/```[\s\S]*?```|`[^`]*`|https?:\/\/\S+|\S+\/\S+/g, ' ')
  .toLowerCase();
const words = text.match(/[a-zàâçéèêëîïôûùüÿœ]+/g) ?? [];

const FR = new Set('je tu il elle on nous vous ils le la les un une des du de et est pas que qui quoi pour avec dans sur ce cette ces mon ma mes ton ta tes son sa ses leur au aux ou mais donc car fait faire fais veux peux dois aussi plus moins tout tous toute toutes comme quand oui non merci ça svp ajoute regarde'.split(' '));
const EN = new Set('i you he she we they the a an and is are was were not that which what for with in on this these those my your his her its our their or but so because do does make want can should also more less all every like when yes no please add look'.split(' '));

const fr = words.filter(w => FR.has(w)).length + 2 * (text.match(/[àâçéèêëîïôûùüÿœ]/g) ?? []).length;
const en = words.filter(w => EN.has(w)).length;

if (fr === en) {
  if (previous) emit(previous);
  process.exit(0);
}
const guess = fr > en ? 'French' : 'English';
const isClearMajority = Math.max(fr, en) >= 3 && Math.max(fr, en) >= 2 * Math.min(fr, en);
if (previous && guess !== previous && !isClearMajority) emit(previous);
if (stateFile) {
  try {
    mkdirSync(dirname(stateFile), { recursive: true });
    writeFileSync(stateFile, guess);
  } catch {}
}
emit(guess);
