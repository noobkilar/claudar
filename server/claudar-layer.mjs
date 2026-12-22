import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUESTION_HOOK } from './question-hook.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const shipped = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.startsWith('claudar-')).sort() : []);
const PREAMBLE = "The developer's rules for the sessions Claudar starts. Follow them as you do CLAUDE.md.";
const ADDON_PREAMBLE = 'Rules of the addons that are on in Claudar. Follow them as you do CLAUDE.md.';
// What Claude Code keeps of one hook's context.
const HOOK_CONTEXT_CAP = 10_000;
// A hook, not --append-system-prompt-file: subagents never see an appended prompt, and a resumed
// session reuses the system prompt it first recorded.
const EVENTS = [
  { event: 'SessionStart', file: 'session-start.json', matcher: 'startup|resume|clear|compact|fork' },
  { event: 'SubagentStart', file: 'subagent-start.json' },
];

export const defaultPlaywrightDir = (env = process.env) =>
  env.CLAUDAR_PLAYWRIGHT_DIR || join(env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'claudar', 'playwright');

// install.sh leaves the skill there once Claudar's own CLI is installed.
function addPlaywright(pluginDir, playwrightDir) {
  const skill = join(playwrightDir, 'skills-home', '.claude', 'skills', 'playwright-cli');
  if (!existsSync(skill)) return false;
  cpSync(skill, join(pluginDir, 'skills', 'playwright-cli'), { recursive: true });
  cpSync(join(REPO, 'scripts', 'playwright-cli'), join(pluginDir, 'bin', 'playwright-cli'));
  return true;
}

// Claude Code appends a plugin's bin/ to PATH: a playwright-cli already on it would win.
const BIN_FIRST = `[ -z "$CLAUDE_ENV_FILE" ] || echo "export PATH=\\"\${CLAUDE_PLUGIN_ROOT}/bin:\\$PATH\\"" >> "$CLAUDE_ENV_FILE"`;

// A running session reads these again: replaced whole, never read half written.
function replaceFile(path, text) {
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
}

function writeHooks(pluginDir, { coreRules, addonRules, hasBin }) {
  const hooksDir = join(pluginDir, 'hooks');
  mkdirSync(hooksDir, { recursive: true });
  const hooks = { PreToolUse: [QUESTION_HOOK] };
  const context = (event, parts) => (parts.length ? { hookSpecificOutput: { hookEventName: event, additionalContext: parts.join('\n\n') } } : {});
  const add = ({ event, matcher }, file, parts) => {
    replaceFile(join(hooksDir, file), JSON.stringify(context(event, parts)));
    (hooks[event] ??= []).push({ ...(matcher && { matcher }), hooks: [{ type: 'command', command: `cat "\${CLAUDE_PLUGIN_ROOT}/hooks/${file}"` }] });
  };
  for (const spec of EVENTS) {
    if (coreRules.length) add(spec, spec.file, [PREAMBLE, ...coreRules]);
    // Registered even with no rule: an addon switched on later reaches a running session through it.
    add(spec, `addons-${spec.file}`, addonRules.length ? [ADDON_PREAMBLE, ...addonRules] : []);
  }
  if (hasBin) hooks.SessionStart.push({ hooks: [{ type: 'command', command: BIN_FIRST }] });
  replaceFile(join(hooksDir, 'hooks.json'), JSON.stringify({ hooks }));
}

function fitting(addons) {
  const kept = [];
  const leftOut = [];
  let length = ADDON_PREAMBLE.length;
  for (const addon of addons) {
    const rules = addon.rules.map((text) => text.trim()).filter(Boolean);
    const added = rules.reduce((sum, rule) => sum + rule.length + 2, 0);
    if (length + added > HOOK_CONTEXT_CAP) { leftOut.push(addon.id); continue; }
    length += added;
    kept.push({ ...addon, rules });
  }
  return { kept, leftOut };
}

// The CLIs of the addons that are on, first named first kept: one name is one command.
function writeBins(pluginDir, addons) {
  const binDir = join(pluginDir, 'bin');
  const taken = new Set(existsSync(binDir) ? readdirSync(binDir) : []);
  for (const addon of addons) {
    for (const { name, file } of addon.bin ?? []) {
      if (taken.has(name)) { console.error(`addon ${addon.id}: the CLI « ${name} » is already given, left out`); continue; }
      mkdirSync(binDir, { recursive: true });
      copyFileSync(file, join(binDir, name));
      chmodSync(join(binDir, name), 0o755);
      taken.add(name);
    }
  }
  return taken.size > 0;
}

function writeSkills(pluginDir, folders, playwrightDir) {
  const skillsDir = join(pluginDir, 'skills');
  mkdirSync(skillsDir, { recursive: true });
  const wanted = new Map();
  for (const folder of folders) if (!wanted.has(basename(folder))) wanted.set(basename(folder), folder);
  for (const name of readdirSync(skillsDir)) if (!wanted.has(name)) rmSync(join(skillsDir, name), { recursive: true, force: true });
  for (const [name, folder] of wanted) {
    rmSync(join(skillsDir, name), { recursive: true, force: true });
    cpSync(folder, join(skillsDir, name), { recursive: true });
  }
  rmSync(join(pluginDir, 'bin'), { recursive: true, force: true });
  return Boolean(playwrightDir) && addPlaywright(pluginDir, playwrightDir);
}

// What only a session Claudar launches gets, as one plugin for its command line: the question hook,
// the skills (named claudar:<skill>), the hooks handing the rules to it and its subagents, and
// Claudar's own Playwright CLI, on that session's PATH. Written again in place at every addon change.
export function writeClaudarLayer({ root = REPO, dir, playwrightDir, addons = [] }) {
  const pluginDir = join(dir, 'plugin');
  mkdirSync(join(pluginDir, '.claude-plugin'), { recursive: true });
  writeFileSync(join(pluginDir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'claudar', version: '1.0.0', description: 'The question hook, rules and skills of the sessions Claudar starts' }));
  const core = (folder) => shipped(join(root, folder)).map((name) => join(root, folder, name));
  const { kept, leftOut } = fitting(addons);
  const hasPlaywright = writeSkills(pluginDir, [...core('skills'), ...kept.flatMap((a) => a.skills)], playwrightDir);
  const hasBin = writeBins(pluginDir, kept) || hasPlaywright;
  writeHooks(pluginDir, { coreRules: core('rules').map((path) => readFileSync(path, 'utf8').trim()), addonRules: kept.flatMap((a) => a.rules), hasBin });
  return { pluginDir, leftOut };
}
