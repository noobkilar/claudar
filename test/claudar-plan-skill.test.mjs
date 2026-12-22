import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const skill = () => readFileSync(new URL('../skills/claudar-plan/SKILL.md', import.meta.url), 'utf8');

test('the skill states the shared vocabulary', () => {
  const text = skill();
  for (const word of ['spec.md', 'plan.md', 'qa.md', '[STOP]', '[CHANGE]', '[INFO]', 'SendMessage', 'ListAgents', 'Next: <step> <folder path>', 'Report to:', '[INFO] stopped']) assert.ok(text.includes(word), word);
  assert.match(text, /^---\nname: claudar-plan\ndescription: .+\n---\n/);
  assert.doesNotMatch(text, /[–—]/);
});

test('the skill is for the sessions of an orchestrator only, and no rule loads it everywhere', () => {
  assert.match(skill(), /\ndescription: Use only in a session started by a Claudar orchestrator/);
  assert.equal(existsSync(new URL('../rules/claudar-plan.md', import.meta.url)), false);
  assert.doesNotMatch(skill(), /herdr (tab|agent)/);
});

test('the orchestrator stops and resumes without asking', () => {
  assert.doesNotMatch(skill(), /sends only on yes|the owner's click/);
  assert.match(skill(), /orchestrator[^.]+without asking/);
});

test('the skill stays within its size budget', () => {
  const SKILL_CHARS_MAX = 5553 + 500;
  assert.ok(skill().length <= SKILL_CHARS_MAX);
});

test('a session given a mission file takes its steps, proofs and ending from it', () => {
  const text = skill().replace(/\s+/g, ' ');
  assert.match(text, /names a mission file[^.]+steps, proofs and ending from that file[^.]+wins over this skill/);
  assert.match(text, /`claudar-report`[^.]+no `Next:` line/);
});

test('a step reports once, by claudar-report or else by SendMessage, and Claudar closes it', () => {
  assert.match(skill(), /claudar-report <file>/);
  assert.match(skill(), /refused or missing[^.]+`SendMessage`[^.]+never both/);
  assert.match(skill(), /Claudar closes your session/);
  assert.doesNotMatch(skill(), /closes yours|Everything between sessions/);
});

test('worktrees and slots have one folder each, named by a practice and the skill', () => {
  const rule = readFileSync(new URL('../practices/rules/workflow-worktrees.md', import.meta.url), 'utf8');
  assert.match(rule, /<projects>\/\.worktrees\/<repo>-<ticket>/);
  assert.match(rule, /<projects>\/\.slots\/<n>\//);
  assert.ok(rule.split('\n').length <= 20, 'loaded in every session: kept short');
  assert.match(skill(), /<projects>\/\.worktrees\/<repo>-<ticket>/);
  assert.doesNotMatch(skill(), /next to the repo/);
});

test('an execution dispatches the light agents, one review per group', () => {
  for (const wanted of [/claudar-implementer/, /claudar-reviewer/, /One review per group/, /no final review/, /guarantee of the repo's `CLAUDE\.md`/]) assert.match(skill(), wanted);
});

test('a session whose mission file names a lot stays in that lot worktree', () => {
  assert.match(skill().replace(/\s+/g, ' '), /mission file that names a lot confines you to that lot's worktree/);
});
