import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeGateOf } from '../server/flowmergegate.mjs';

const GH = 'https://github.com/o/r/pull/12';
const gates = { pr: { by: 'agent' }, review: { by: 'subagent' }, merge: { by: 'merge', needs: ['review', 'pr'] } };
const workOf = (proofs, merge) => ({ flow: { ...(merge && { merge }), gates }, proofs });
const passed = { review: 'passed', pr: 'passed', merge: 'held' };

test('the URL is the first token of the verdict of a gate the merge needs, with its host and the policy', () => {
  const work = workOf({ pr: { kind: 'verdict', text: `${GH} opened, see below` } }, 'auto');
  assert.deepEqual(mergeGateOf(work, passed), { policy: 'auto', url: GH, host: 'github.com' });
});

test('the policy defaults to ask', () => {
  assert.equal(mergeGateOf(workOf({}), passed).policy, 'ask');
});

test('no URL when the first token is not one, or the gate has not passed', () => {
  const noUrl = workOf({ pr: { kind: 'verdict', text: 'opened, see https://github.com/o/r/pull/12' } });
  assert.deepEqual(mergeGateOf(noUrl, passed), { policy: 'ask', url: null, host: null });
  const notPassed = workOf({ pr: { kind: 'verdict', text: GH } });
  assert.equal(mergeGateOf(notPassed, { ...passed, pr: 'failed' }).url, null);
  assert.equal(mergeGateOf(workOf({ pr: { kind: 'verdict', text: 'ftp://x/y' } }), passed).url, null);
});

test('the first needed gate that carries a URL wins', () => {
  const work = workOf({ review: { kind: 'verdict', text: 'clean' }, pr: { kind: 'verdict', text: GH } });
  assert.equal(mergeGateOf(work, passed).url, GH);
});
