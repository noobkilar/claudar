import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MISSIONS, MISSION_AGENTS, REPORT_LAUNCH_ARGS, missionArgs } from '../server/missions.mjs';

const HOME = '/home/someone';
const BUILD_TOOLS = 'Read,Edit,Write,Bash,Skill,ToolSearch,Agent,Monitor,TaskStop,AskUserQuestion,SendMessage,ListAgents';
const RESEARCH_TOOLS = 'Read,Write,Bash,Skill,ToolSearch,WebSearch,WebFetch,Agent,AskUserQuestion,SendMessage,ListAgents';

const setup = (t, prefix = 'claudar-missions-') => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (o) => missionArgs({ dir, conf: null, home: HOME, ...o });
};
const after = (args, flag) => args[args.indexOf(flag) + 1];
const settingsOf = (args) => JSON.parse(readFileSync(after(args, '--settings'), 'utf8'));

test('each mission has the tools of the spec, full keeps them all', () => {
  const sorted = (list) => list && [...list].sort();
  assert.deepEqual(Object.fromEntries(Object.entries(MISSIONS).map(([name, m]) => [name, sorted(m.tools)])), {
    research: sorted(RESEARCH_TOOLS.split(',')),
    plan: sorted([...RESEARCH_TOOLS.split(','), 'Edit']),
    build: sorted(BUILD_TOOLS.split(',')),
    check: sorted(BUILD_TOOLS.split(',')),
    full: null,
  });
});

test('the two agents of a build session carry their tools and no model', () => {
  assert.deepEqual(Object.keys(MISSION_AGENTS), ['claudar-implementer', 'claudar-reviewer']);
  assert.deepEqual(MISSION_AGENTS['claudar-implementer'].tools, ['Read', 'Edit', 'Write', 'Bash']);
  assert.deepEqual(MISSION_AGENTS['claudar-reviewer'].tools, ['Read', 'Bash']);
  for (const agent of Object.values(MISSION_AGENTS)) {
    assert.deepEqual(Object.keys(agent), ['description', 'prompt', 'tools']);
    assert.ok(agent.description && agent.prompt);
  }
});

test('full, no mission and an unknown one launch as before', (t) => {
  const args = setup(t);
  for (const mission of ['full', undefined, 'nope', 'constructor']) assert.deepEqual(args({ mission }), REPORT_LAUNCH_ARGS, String(mission));
});

test('build and check name their settings, tools and agents, the variadic --allowedTools last', (t) => {
  const args = setup(t);
  for (const mission of ['build', 'check']) {
    const out = args({ mission });
    assert.deepEqual([out[0], out[2], out[3], out[4]], ['--settings', '--tools', BUILD_TOOLS, '--agents']);
    assert.deepEqual(out.slice(6), REPORT_LAUNCH_ARGS);
    const agentsFile = /^"\$\(cat (.+)\)"$/.exec(out[5])[1];
    assert.deepEqual(JSON.parse(readFileSync(agentsFile, 'utf8')), MISSION_AGENTS);
    for (const file of [out[1], agentsFile]) assert.equal(statSync(file).mode & 0o777, 0o600);
  }
});

test('research and plan are given no agents', (t) => {
  const args = setup(t);
  for (const mission of ['research', 'plan']) {
    const out = args({ mission });
    assert.ok(!out.includes('--agents'), mission);
    assert.deepEqual(out.slice(4), REPORT_LAUNCH_ARGS);
  }
});

test('a directory the shell would split is quoted, inside the cat too', (t) => {
  const out = setup(t, "claudar mi's-")({ mission: 'build' });
  for (const quoted of [out[1], /^"\$\(cat (.+)\)"$/.exec(out[5])[1]]) assert.match(quoted, /^'.*claudar mi'\\''s-.*'$/);
});

test('connectors are off unless asked for, in another file', (t) => {
  const args = setup(t);
  const off = args({ mission: 'build' });
  const on = args({ mission: 'build', hasConnectors: true });
  assert.notEqual(after(off, '--settings'), after(on, '--settings'));
  assert.deepEqual(settingsOf(off), { disableClaudeAiConnectors: true });
  assert.deepEqual(settingsOf(on), {});
});

test('the profile excludes rule files and turns skills off, per mission', (t) => {
  const args = setup(t);
  const conf = { build: { excludedRules: ['a.md'], skillsOff: ['x:y'] } };
  assert.deepEqual(settingsOf(args({ mission: 'build', conf })), { disableClaudeAiConnectors: true, claudeMdExcludes: [`${HOME}/.claude/rules/a.md`], skillOverrides: { 'x:y': 'off' } });
  assert.deepEqual(settingsOf(args({ mission: 'plan', conf })), { disableClaudeAiConnectors: true });
});

test('what is not a list of plain rule file names excludes nothing and warns once', (t) => {
  const args = setup(t);
  const warn = t.mock.method(console, 'warn', () => {});
  for (const excludedRules of [['../CLAUDE.md', 'b', 3], 'a.md']) {
    warn.mock.resetCalls();
    assert.deepEqual(settingsOf(args({ mission: 'build', conf: { build: { excludedRules } } })), { disableClaudeAiConnectors: true });
    assert.equal(warn.mock.callCount(), 1);
  }
});

test('skills that are not a list of names are ignored and warned about', (t) => {
  const args = setup(t);
  const warn = t.mock.method(console, 'warn', () => {});
  assert.deepEqual(settingsOf(args({ mission: 'build', conf: { build: { skillsOff: 'x:y' } } })), { disableClaudeAiConnectors: true });
  assert.equal(warn.mock.callCount(), 1);
});

test('a missions value or entry that is not an object excludes nothing and warns once', (t) => {
  const args = setup(t);
  const warn = t.mock.method(console, 'warn', () => {});
  const wrong = ['x', '', 3, false, [], [{ excludedRules: ['a.md'] }]];
  for (const conf of [...wrong, ...wrong.map((build) => ({ build }))]) {
    warn.mock.resetCalls();
    assert.deepEqual(settingsOf(args({ mission: 'build', conf })), { disableClaudeAiConnectors: true }, JSON.stringify(conf));
    assert.equal(warn.mock.callCount(), 1, JSON.stringify(conf));
  }
  warn.mock.resetCalls();
  for (const conf of [null, {}, { build: null }]) args({ mission: 'build', conf });
  assert.equal(warn.mock.callCount(), 0);
});

test('the typed launch line stays short', (t) => {
  const conf = { build: { excludedRules: Array.from({ length: 30 }, (_, i) => `workflow-rule-${i}.md`), skillsOff: ['x:y'] } };
  const line = ['claude', '--plugin-dir', `${HOME}/.local/state/claudar/layer/plugin`, ...setup(t)({ mission: 'build', conf })].join(' ');
  assert.ok(Buffer.byteLength(line) < 1500, `${Buffer.byteLength(line)} bytes`);
});

test('a mission the profile names that does not exist, and a plugin skill, are warned about', (t) => {
  const args = setup(t);
  const warn = t.mock.method(console, 'warn', () => {});
  for (const conf of [{ Build: {} }, { full: {} }, { build: { skillsOff: ['plugin:name'] } }]) {
    warn.mock.resetCalls();
    args({ mission: 'build', conf });
    assert.equal(warn.mock.callCount(), 1, JSON.stringify(conf));
  }
});
