import { existsSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';

// A question on screen is written to the transcript only when a PreToolUse hook matches the tool:
// the command itself has nothing to do.
export const QUESTION_HOOK = {
  matcher: 'AskUserQuestion',
  hooks: [{ type: 'command', command: 'true # claudar: the question reaches the transcript while on screen' }],
};

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function readSettings(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
}

// The same object back when the hook is not in it.
export function withoutQuestionHook(settings) {
  const entries = settings?.hooks?.PreToolUse;
  if (!Array.isArray(entries)) return settings;
  const command = QUESTION_HOOK.hooks[0].command;
  const isOurs = (hook) => hook?.command === command;
  const holdsOurs = (entry) => entry?.matcher === QUESTION_HOOK.matcher && Boolean(entry.hooks?.some(isOurs));
  if (!entries.some(holdsOurs)) return settings;
  const kept = entries.flatMap((entry) => {
    if (!holdsOurs(entry)) return [entry];
    const others = entry.hooks.filter((hook) => !isOurs(hook));
    return others.length ? [{ ...entry, hooks: others }] : [];
  });
  const { PreToolUse, ...hooks } = settings.hooks;
  if (kept.length) hooks.PreToolUse = kept;
  const { hooks: previous, ...rest } = settings;
  return Object.keys(hooks).length ? { ...settings, hooks } : rest;
}

export function removeQuestionHook(claudeSettings) {
  if (!existsSync(claudeSettings)) return 'absent';
  const settings = readSettings(claudeSettings);
  if (!isObject(settings)) return 'unreadable';
  const hooks = settings.hooks ?? {};
  if (!isObject(hooks) || !Array.isArray(hooks.PreToolUse ?? [])) return 'unreadable';
  const cleaned = withoutQuestionHook(settings);
  if (cleaned === settings) return 'absent';
  const path = realpathSync(claudeSettings);
  writeFileSync(`${path}.tmp`, `${JSON.stringify(cleaned, null, 2)}\n`, { mode: statSync(path).mode & 0o777 });
  renameSync(`${path}.tmp`, path);
  return 'removed';
}
