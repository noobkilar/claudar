import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeClaudarLayer } from '../server/claudar-layer.mjs';
import { layerAddons } from '../server/installed.mjs';
import { QUESTION_HOOK } from '../server/question-hook.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const temp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'layer-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };

// What Claude Code gets back when the plugin's hook for that event runs.
function hookOutput(pluginDir, event) {
  const [group] = JSON.parse(readFileSync(join(pluginDir, 'hooks', 'hooks.json'), 'utf8')).hooks[event];
  const out = JSON.parse(execFileSync('sh', ['-c', group.hooks[0].command], { env: { ...process.env, CLAUDE_PLUGIN_ROOT: pluginDir }, encoding: 'utf8' }));
  assert.equal(out.hookSpecificOutput.hookEventName, event);
  return { matcher: group.matcher, context: out.hookSpecificOutput.additionalContext };
}

// Claude Code keeps 10,000 characters of a hook's context: past that the session gets a file path and
// a preview, and nothing asks it to read the file. The margin leaves room to notice before that.
const HOOK_CONTEXT_CAP = 10_000;
const MARGIN = 1_000;

const groups = (pluginDir, event) => JSON.parse(readFileSync(join(pluginDir, 'hooks', 'hooks.json'), 'utf8')).hooks[event] ?? [];
// The hook that hands the addons' rules: the one whose file a running session reads again.
function addonContext(pluginDir, event = 'SessionStart') {
  const group = groups(pluginDir, event).find((g) => g.hooks[0].command.includes('addons-'));
  const out = JSON.parse(execFileSync('sh', ['-c', group.hooks[0].command], { env: { ...process.env, CLAUDE_PLUGIN_ROOT: pluginDir }, encoding: 'utf8' }));
  return out.hookSpecificOutput?.additionalContext ?? '';
}
const rulesIn = () => readdirSync(join(repo, 'rules')).map((name) => readFileSync(join(repo, 'rules', name), 'utf8').trim());

test('every claudar rule reaches a session at each way it starts, and its subagents', (t) => {
  const { pluginDir } = writeClaudarLayer({ dir: temp(t) });
  const session = hookOutput(pluginDir, 'SessionStart');
  assert.deepEqual(session.matcher.split('|'), ['startup', 'resume', 'clear', 'compact', 'fork']);
  for (const rule of rulesIn()) assert.ok(`${session.context}\n${addonContext(pluginDir)}`.includes(rule), rule.slice(0, 40));
  assert.equal(hookOutput(pluginDir, 'SubagentStart').context, session.context);
  assert.equal(addonContext(pluginDir, 'SubagentStart'), addonContext(pluginDir));
});

test('the rules stay under what Claude Code keeps of a hook\'s output', (t) => {
  const written = writeClaudarLayer({ dir: temp(t) });
  const { context } = hookOutput(written.pluginDir, 'SessionStart');
  assert.ok(context.length + addonContext(written.pluginDir).length <= HOOK_CONTEXT_CAP - MARGIN, 'shorten rules/claudar-* or move detail to a skill');
  assert.deepEqual(written.leftOut, []);
});

test('every claudar skill is in the plugin', (t) => {
  const { pluginDir } = writeClaudarLayer({ dir: temp(t) });
  assert.equal(JSON.parse(readFileSync(join(pluginDir, '.claude-plugin', 'plugin.json'), 'utf8')).name, 'claudar');
  for (const name of readdirSync(join(repo, 'skills'))) {
    assert.equal(readFileSync(join(pluginDir, 'skills', name, 'SKILL.md'), 'utf8'), readFileSync(join(repo, 'skills', name, 'SKILL.md'), 'utf8'));
  }
});

test('switching an addon off and on rewrites its rule and skill in place', (t) => {
  const dir = temp(t);
  const addonDir = temp(t);
  put(join(addonDir, 'rules', 'use.md'), 'rule of tool\n');
  put(join(addonDir, 'skills', 'tool-do', 'SKILL.md'), '---\nname: tool-do\ndescription: does it\n---\nbody\n');
  const installed = [{ id: 'tool', dir: addonDir, error: null, manifest: { rules: ['rules/use.md'], skills: ['skills/tool-do'] } }];
  const isOn = { tool: true };
  const write = () => writeClaudarLayer({ dir, addons: layerAddons({ installed, isOn: (id) => isOn[id] !== false }) });
  const { pluginDir } = write();
  const hooks = readFileSync(join(pluginDir, 'hooks', 'hooks.json'), 'utf8');
  for (const expected of [false, true]) {
    isOn.tool = expected;
    write();
    assert.equal(addonContext(pluginDir).includes('rule of tool'), expected);
    assert.equal(hookOutput(pluginDir, 'SessionStart').context.includes('rule of tool'), false);
    assert.equal(existsSync(join(pluginDir, 'skills', 'tool-do')), expected);
    assert.equal(readFileSync(join(pluginDir, 'hooks', 'hooks.json'), 'utf8'), hooks);
  }
});

test('an addon whose rules do not fit the shared budget is left out, the next one still fits', (t) => {
  const skill = join(temp(t), 'big-do');
  put(join(skill, 'SKILL.md'), 'x');
  const addons = [{ id: 'one', rules: ['a'.repeat(6_000)], skills: [] }, { id: 'big', rules: ['b'.repeat(6_000)], skills: [skill] }, { id: 'two', rules: ['small rule'], skills: [] }];
  const written = writeClaudarLayer({ root: temp(t), dir: temp(t), addons });
  assert.deepEqual(written.leftOut, ['big']);
  const context = addonContext(written.pluginDir);
  assert.ok(context.length <= HOOK_CONTEXT_CAP);
  assert.match(context, /small rule$/);
  assert.equal(existsSync(join(written.pluginDir, 'skills', 'big-do')), false);
});

test('only claudar- files are taken, and a second write drops what is no longer shipped', (t) => {
  const root = temp(t);
  const dir = temp(t);
  put(join(root, 'rules', 'claudar-a.md'), 'rule a');
  put(join(root, 'rules', 'mine.md'), 'not shipped');
  put(join(root, 'skills', 'claudar-x', 'SKILL.md'), 'x');
  put(join(root, 'skills', 'other', 'SKILL.md'), 'other');
  const first = writeClaudarLayer({ root, dir });
  const { context } = hookOutput(first.pluginDir, 'SessionStart');
  assert.match(context, /rule a$/);
  assert.doesNotMatch(context, /not shipped/);
  assert.deepEqual(readdirSync(join(first.pluginDir, 'skills')), ['claudar-x']);
  rmSync(join(root, 'skills', 'claudar-x'), { recursive: true });
  put(join(root, 'skills', 'claudar-y', 'SKILL.md'), 'y');
  assert.deepEqual(readdirSync(join(writeClaudarLayer({ root, dir }).pluginDir, 'skills')), ['claudar-y']);
});

const preToolUse = (pluginDir) => JSON.parse(readFileSync(join(pluginDir, 'hooks', 'hooks.json'), 'utf8')).hooks.PreToolUse;

test('a session Claudar starts carries the question hook, rules or not', (t) => {
  assert.deepEqual(preToolUse(writeClaudarLayer({ dir: temp(t) }).pluginDir), [QUESTION_HOOK]);
  const bare = writeClaudarLayer({ root: temp(t), dir: temp(t) }).pluginDir;
  assert.deepEqual(preToolUse(bare), [QUESTION_HOOK]);
  assert.equal(addonContext(bare), '');
  assert.equal(groups(bare, 'SessionStart').length, 1);
});

test('Claudar\'s own Playwright travels in the plugin once installed, and only then', (t) => {
  const playwrightDir = temp(t);
  const without = writeClaudarLayer({ root: temp(t), dir: temp(t), playwrightDir }).pluginDir;
  assert.equal(existsSync(join(without, 'skills', 'playwright-cli')), false);
  assert.equal(existsSync(join(without, 'bin')), false);
  const skill = join(playwrightDir, 'skills-home', '.claude', 'skills', 'playwright-cli');
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, 'SKILL.md'), 'the skill');
  const pluginDir = writeClaudarLayer({ root: temp(t), dir: temp(t), playwrightDir }).pluginDir;
  assert.equal(readFileSync(join(pluginDir, 'skills', 'playwright-cli', 'SKILL.md'), 'utf8'), 'the skill');
  const ran = execFileSync(join(pluginDir, 'bin', 'playwright-cli'), ['--version'], { encoding: 'utf8', env: { HOME: temp(t), PATH: '/usr/bin:/bin', CLAUDAR_PLAYWRIGHT_DIR: fakeCli(t) } });
  assert.match(ran, /^--version \S+\/browsers \S+\/cli\.config\.json\n$/);

  const envFile = join(temp(t), 'env');
  for (const { hooks } of JSON.parse(readFileSync(join(pluginDir, 'hooks', 'hooks.json'), 'utf8')).hooks.SessionStart) {
    for (const hook of hooks) execFileSync('bash', ['-c', hook.command], { env: { PATH: '/usr/bin:/bin', CLAUDE_PLUGIN_ROOT: pluginDir, CLAUDE_ENV_FILE: envFile } });
  }
  const found = execFileSync('bash', ['-c', `. "${envFile}" && command -v playwright-cli`], { encoding: 'utf8', env: { PATH: `${join(fakeCli(t), 'npm', 'bin')}:/usr/bin:/bin` } });
  assert.equal(found.trim(), join(pluginDir, 'bin', 'playwright-cli'));
});

function fakeCli(t) {
  const dir = temp(t);
  mkdirSync(join(dir, 'npm', 'bin'), { recursive: true });
  writeFileSync(join(dir, 'npm', 'bin', 'playwright-cli'), '#!/bin/sh\necho "$1 $PLAYWRIGHT_BROWSERS_PATH $PLAYWRIGHT_MCP_CONFIG"\n', { mode: 0o755 });
  return dir;
}

test('an addon\'s CLIs land in the plugin bin, executable, first on the PATH, and leave with the addon', (t) => {
  const dir = temp(t);
  const file = join(temp(t), 'tool-run');
  put(file, '#!/bin/sh\necho hi\n');
  const addons = [{ id: 'tool', rules: [], skills: [], bin: [{ name: 'tool-run', file }] }];
  const { pluginDir } = writeClaudarLayer({ dir, addons });
  const copy = join(pluginDir, 'bin', 'tool-run');
  assert.equal(readFileSync(copy, 'utf8'), '#!/bin/sh\necho hi\n');
  assert.equal(execFileSync(copy, { encoding: 'utf8' }), 'hi\n');
  assert.ok(JSON.stringify(JSON.parse(readFileSync(join(pluginDir, 'hooks', 'hooks.json'), 'utf8'))).includes('/bin:'), 'the SessionStart hook puts bin first');
  writeClaudarLayer({ dir, addons: [] });
  assert.equal(existsSync(copy), false);
});

test('two addons naming the same CLI: the first keeps it, the second is left out of the bin', (t) => {
  const a = join(temp(t), 'same'); put(a, 'first');
  const b = join(temp(t), 'same'); put(b, 'second');
  const { pluginDir } = writeClaudarLayer({ dir: temp(t), addons: [
    { id: 'one', rules: [], skills: [], bin: [{ name: 'same', file: a }] },
    { id: 'two', rules: [], skills: [], bin: [{ name: 'same', file: b }] },
  ] });
  assert.equal(readFileSync(join(pluginDir, 'bin', 'same'), 'utf8'), 'first');
});
