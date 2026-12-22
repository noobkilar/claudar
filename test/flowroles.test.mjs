import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rolesOf } from '../server/flowroles.mjs';

const flow = {
  roles: {
    implementer: { agent: 'claudar-implementer', when: [{ touches: 'web/**', agent: 'page-dev' }, { touches: ['server/**'], agent: 'server-dev' }] },
    reviewer: { agent: 'claudar-reviewer' },
  },
};
const known = ['claudar-implementer', 'claudar-reviewer', 'page-dev', 'server-dev'];

test('the first when whose touches overlap the lot decides the implementer', () => {
  const roles = rolesOf(flow, { touches: ['web/src/**'] }, known);
  assert.deepEqual(roles, { implementer: 'page-dev', reviewer: 'claudar-reviewer', notes: [] });
  assert.equal(rolesOf(flow, { touches: ['server/flow.mjs'] }, known).implementer, 'server-dev');
});

test('no when matching falls back to agent', () => {
  assert.equal(rolesOf(flow, { touches: ['docs/**'] }, known).implementer, 'claudar-implementer');
});

test('an agent not in known becomes general-purpose with a note', () => {
  const roles = rolesOf(flow, { touches: ['web/**'] }, ['claudar-implementer']);
  assert.equal(roles.implementer, 'general-purpose');
  assert.equal(roles.reviewer, 'general-purpose');
  assert.equal(roles.notes.length, 2);
  assert.match(roles.notes[0], /page-dev.*general-purpose/);
  assert.match(roles.notes[1], /claudar-reviewer.*general-purpose/);
});

test('a flow with no roles gives general-purpose without a note', () => {
  assert.deepEqual(rolesOf({}, { touches: ['a/**'] }, []), { implementer: 'general-purpose', reviewer: 'general-purpose', notes: [] });
});

test('the default flow and the built-in list name agents that a build session really has', async () => {
  const { MISSION_AGENTS } = await import('../server/missions.mjs');
  const { BUILT_IN_AGENTS } = await import('../server/flowwork.mjs');
  const defaults = JSON.parse(readFileSync(new URL('../flows/default.json', import.meta.url), 'utf8'));
  for (const { agent } of Object.values(defaults.roles)) assert.ok(agent in MISSION_AGENTS, agent);
  for (const agent of BUILT_IN_AGENTS.filter((name) => name !== 'general-purpose')) assert.ok(agent in MISSION_AGENTS, agent);
});
