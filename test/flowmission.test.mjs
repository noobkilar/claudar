import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missionFileName, missionText } from '../server/flowmission.mjs';
import { gateStates } from '../server/flowledger.mjs';
import { TOOLS } from '../server/orchestrator.mjs';
import { MASTER_AGENT } from '../server/master.mjs';

const HEAD = 'a'.repeat(40);
const shipped = JSON.parse(readFileSync(new URL('../flows/default.json', import.meta.url), 'utf8'));
const MERGE_LINE = 'Once every gate above passed and the pull request is open, run `claudar-gate merge`: it merges that commit only.';

const workOf = (merge) => ({ id: 'f1', repo: 'api', folder: '/p', request: 'r', flow: { ...shipped, ...(merge && { merge }) }, planFolder: '/p/plan', proofs: {}, sessions: {}, failures: {} });
const missionOf = (work, gate) => missionText(work, gate, { stateOfGate: gateStates(work, HEAD) });

test('under auto, only the session hosting the gate the merge needs is told to merge', () => {
  const work = workOf('auto');
  assert.ok(missionOf(work, 'e2e').trimEnd().endsWith(MERGE_LINE));
  for (const gate of ['plan', 'build', 'validate']) assert.ok(!missionOf(work, gate).includes('claudar-gate merge'), gate);
});

test('under ask and never, no mission mentions merging', () => {
  for (const merge of ['ask', 'never', undefined]) {
    for (const gate of ['plan', 'build', 'validate', 'e2e']) assert.doesNotMatch(missionOf(workOf(merge), gate), /claudar-gate merge/, `${merge} ${gate}`);
  }
});

test('retry_gate says the merge gate is the developer\'s', () => {
  assert.match(TOOLS.find((tool) => tool.name === 'retry_gate').description, /merge gate is the developer's/);
});

test('the master prompt stays within its budget', () => {
  assert.ok(MASTER_AGENT.trim().length <= 6500);
});

const lotOptions = {
  lot: { id: 'api', folder: '/w/api-f1-api', branch: 'b-api' },
  lotFile: '/p/plan/lots/api.md',
  contract: '/p/plan/contract.md',
  rules: ['/p/.claude/rules/server.md'],
  roles: { implementer: 'server-dev', reviewer: 'claudar-reviewer', notes: ['reviewer: agent "x" does not exist, using general-purpose'] },
};

test('a lot mission names the lot file, contract, rule files, roles, notes and worktree as paths', () => {
  const work = workOf();
  const text = missionText(work, 'build', { stateOfGate: gateStates(work, HEAD), ...lotOptions });
  for (const line of [
    'Lot: api', 'Lot file: /p/plan/lots/api.md', 'Contract: /p/plan/contract.md', 'Rule file: /p/.claude/rules/server.md',
    'Implementer: server-dev', 'Reviewer: claudar-reviewer', 'Note: reviewer: agent "x" does not exist, using general-purpose',
    'Work in /w/api-f1-api on branch b-api',
  ]) assert.ok(text.split('\n').includes(line), line);
});

test('a lot mission without a contract has no contract line', () => {
  const work = workOf();
  assert.doesNotMatch(missionText(work, 'build', { stateOfGate: gateStates(work, HEAD), ...lotOptions, contract: null }), /Contract:/);
});

test('a work-level mission holds none of the lot lines', () => {
  assert.doesNotMatch(missionOf(workOf(), 'build'), /^(Lot|Lot file|Contract|Rule file|Implementer|Reviewer|Note|Work in)\b/m);
});

test('the plan mission names the lot files to write, the others do not', () => {
  assert.match(missionOf(workOf(), 'plan'), /`lots\.json`, `contract\.md` and `lots\/<id>\.md`/);
  assert.doesNotMatch(missionOf(workOf(), 'build'), /lots\.json/);
});

test('the mission file name carries the lot only when there is one', () => {
  assert.equal(missionFileName('f1', 'build', 'api'), 'f1-build-api.md');
  assert.equal(missionFileName('f1', 'build', null), 'f1-build.md');
});

test('a lot mission builds from the lot file and never from plan.md', () => {
  const work = workOf();
  const text = missionText(work, 'build', { stateOfGate: gateStates(work, HEAD), ...lotOptions });
  assert.ok(text.split('\n').includes('Build every unticked task of /p/plan/lots/api.md, and tick them there only: never plan.md, other lots tick it too.'));
  assert.doesNotMatch(text, /unticked task of \/p\/plan\/plan\.md/);
});
