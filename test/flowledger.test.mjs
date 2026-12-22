import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withIntegrate } from '../server/flowlots.mjs';
import { addProof, gateStates, heldGates, isFailure, mergePolicyOf, nextSessions, owedBy } from '../server/flowledger.mjs';

const SHIPPED = JSON.parse(readFileSync(new URL('../flows/default.json', import.meta.url), 'utf8'));
const H1 = '1'.repeat(40);
const H2 = '2'.repeat(40);

const workOf = (extra = {}) => ({ flow: SHIPPED, planFolder: null, isStopped: false, proofs: {}, sessions: {}, failures: {}, ...extra });
const flowOf = (gates) => workOf({ flow: { version: 1, gates } });

let clock = 0;
const at = () => ++clock;
const plan = () => ({ kind: 'plan', planFolder: '/p', head: H1, isClean: true, at: at() });
const developer = () => ({ kind: 'developer', at: at() });
const skip = () => ({ kind: 'skip', at: at() });
const run = (exitCode = 0, head = H1, isClean = true) => ({ kind: 'command', exitCode, head, isClean, logPath: '/tmp/x.log', at: at() });
const verdict = (value = 'pass', head = H1, isClean = true) => ({ kind: 'verdict', verdict: value, text: 't', head, isClean, at: at() });
const pass = (head) => verdict('pass', head);
const fail = (head) => verdict('fail', head);

const after = (work, ...steps) => steps.reduce((w, [gate, proof]) => addProof(w, gate, proof), work);
const approved = () => after(workOf(), ['plan', plan()], ['approve', developer()]);
const built = () => after(approved(), ['tests', run()], ['build', pass()]);
const reviewed = () => after(built(), ['review', pass()], ['validate', pass()]);

test('a gate is ready only when its needs passed', () => {
  assert.deepEqual(gateStates(workOf(), H1), {
    plan: 'ready', approve: 'waiting', build: 'waiting', tests: 'waiting', validate: 'waiting', review: 'waiting', e2e: 'waiting', pr: 'waiting', merge: 'waiting',
  });
  assert.equal(gateStates(after(workOf(), ['plan', plan()]), H1).approve, 'ready');
  const states = gateStates(approved(), H1);
  assert.equal(states.build, 'ready');
  assert.equal(states.tests, 'ready');
  assert.equal(states.review, 'waiting');
});

test('a hosted gate waits for what its session gate waits for', () => {
  assert.equal(gateStates(after(workOf(), ['plan', plan()]), H1).tests, 'waiting');
});

test('a command or verdict proof counts at its head only, on a clean tree', () => {
  const work = built();
  assert.equal(gateStates(work, H1).tests, 'passed');
  assert.equal(gateStates(work, H1).build, 'passed');
  assert.equal(gateStates(work, H2).tests, 'ready');
  assert.equal(gateStates(work, H2).build, 'ready');
  assert.equal(gateStates(after(approved(), ['tests', run(0, H1, false)]), H1).tests, 'ready');
  assert.equal(gateStates(after(approved(), ['build', verdict('pass', H1, false)]), H1).build, 'ready');
});

test('plan, developer and skip proofs never go stale', () => {
  const states = gateStates(after(approved(), ['tests', skip()]), H2);
  assert.equal(states.plan, 'passed');
  assert.equal(states.approve, 'passed');
  assert.equal(states.tests, 'skipped');
});

test('a skipped gate lets its dependants run', () => {
  const work = after(approved(), ['tests', skip()], ['build', pass()]);
  assert.equal(gateStates(work, H1).validate, 'ready');
});

test('a failure reopens build and the failed gate waits for the fix', () => {
  const work = after(built(), ['review', fail()]);
  const states = gateStates(work, H1);
  assert.equal(states.build, 'ready');
  assert.equal(states.review, 'failed');
  assert.equal(states.validate, 'waiting');
  assert.deepEqual(nextSessions(work, H1), ['build']);
});

test('a failed gate is redone once build is re-proven, even at the same head', () => {
  const work = after(built(), ['review', fail()], ['build', pass()]);
  const states = gateStates(work, H1);
  assert.equal(states.build, 'passed');
  assert.equal(states.review, 'ready');
  assert.deepEqual(nextSessions(work, H1), ['validate']);
});

test('a gate further down is redone after the fix too', () => {
  const work = after(reviewed(), ['e2e', fail()], ['build', pass()]);
  assert.equal(gateStates(work, H1).e2e, 'ready');
});

test('a gate hosted in build is redone when build is proven after its failure', () => {
  const work = after(approved(), ['tests', run(1)], ['build', pass()]);
  assert.equal(gateStates(work, H1).tests, 'ready');
  assert.deepEqual(nextSessions(work, H1), ['build']);
});

test('a failed gate hosted in a dead build session reopens it', () => {
  const work = after(built(), ['tests', run(1)]);
  assert.equal(gateStates(work, H1).tests, 'failed');
  assert.equal(gateStates(work, H1).build, 'ready');
  assert.deepEqual(nextSessions(work, H1), ['build']);
});

test('a failed gate with no build gate upstream is ready again', () => {
  assert.equal(gateStates(after(workOf(), ['plan', fail()]), H1).plan, 'ready');
  assert.equal(gateStates(after(approved(), ['build', fail()]), H1).build, 'ready');
  const work = after(approved(), ['build', skip()], ['tests', skip()], ['review', fail()]);
  assert.equal(gateStates(work, H1).review, 'ready');
});

test('a failure at an older head is redone once the head moved', () => {
  const work = after(built(), ['review', fail()], ['build', pass(H2)], ['tests', run(0, H2)]);
  assert.equal(gateStates(work, H2).review, 'ready');
});

test('the second failure of a gate is held and opens nothing', () => {
  const work = after(built(), ['review', fail()], ['build', pass()], ['review', fail()]);
  assert.equal(gateStates(work, H1).review, 'held');
  assert.equal(gateStates(work, H2).review, 'held');
  assert.deepEqual(nextSessions(work, H1), []);
});

test('failures counted without a proof hold the gate too', () => {
  const work = { ...approved(), failures: { build: 2 } };
  assert.equal(gateStates(work, H1).build, 'held');
  assert.deepEqual(nextSessions(work, H1), []);
});

test('a gate that passes at the head is passed whatever it failed before', () => {
  const work = after(approved(), ['tests', run(1)], ['tests', run(1)], ['tests', run()]);
  assert.equal(gateStates(work, H1).tests, 'passed');
});

test('a merge gate is held once its needs passed, never ready', () => {
  assert.equal(gateStates(approved(), H1).merge, 'waiting');
  const work = after(reviewed(), ['e2e', pass()], ['pr', pass()]);
  assert.equal(gateStates(work, H1).merge, 'held');
  assert.deepEqual(nextSessions(work, H1), []);
});

test('a non-blocking failure lets its dependants run and reopens nothing', () => {
  const gates = {
    build: { by: 'session', mission: 'build' },
    lint: { by: 'command', run: 'lint', in: 'build', isBlocking: false },
    check: { by: 'session', mission: 'check', needs: ['build', 'lint'] },
  };
  const work = after(flowOf(gates), ['build', pass()], ['lint', run(1)], ['build', pass()]);
  assert.deepEqual(gateStates(work, H1), { build: 'passed', lint: 'failed', check: 'ready' });
  const twice = after(work, ['lint', run(1)]);
  assert.deepEqual(gateStates(twice, H1), { build: 'passed', lint: 'failed', check: 'ready' });
});

test('a gate of a running session is running until it passes', () => {
  const work = { ...approved(), sessions: { build: { pane: 'p', at: 1 } } };
  assert.equal(gateStates(work, H1).build, 'running');
  assert.equal(gateStates(work, H1).tests, 'running');
  assert.equal(gateStates(after(work, ['tests', run(1)]), H1).tests, 'running');
  assert.equal(gateStates(after(work, ['tests', run()]), H1).tests, 'passed');
  assert.equal(gateStates({ ...work, failures: { tests: 2 } }, H1).tests, 'held');
});

test('the session gates open one at a time, never for a stopped work', () => {
  assert.deepEqual(nextSessions(workOf(), H1), ['plan']);
  assert.deepEqual(nextSessions(approved(), H1), ['build']);
  assert.deepEqual(nextSessions({ ...approved(), sessions: { build: {} } }, H1), []);
  assert.deepEqual(nextSessions({ ...approved(), isStopped: true }, H1), []);
  assert.deepEqual(nextSessions(after(workOf(), ['plan', plan()]), H1), []);
});

test('a session gate opens again for a hosted gate left unproven', () => {
  const work = after(reviewed(), ['e2e', pass()]);
  assert.equal(gateStates(work, H1).e2e, 'passed');
  assert.deepEqual(nextSessions(work, H1), ['e2e']);
});

test('a session owes itself and every gate hosted in it', () => {
  assert.deepEqual(owedBy(workOf(), 'build'), ['build', 'tests']);
  assert.deepEqual(owedBy(workOf(), 'plan'), ['plan']);
});

test('addProof records the proof and counts a failure, leaving the work untouched', () => {
  const work = workOf();
  const failed = addProof(work, 'tests', run(1));
  assert.equal(failed.failures.tests, 1);
  assert.equal(failed.proofs.tests.exitCode, 1);
  assert.equal(addProof(failed, 'review', fail()).failures.review, 1);
  assert.equal(addProof(failed, 'tests', run(1)).failures.tests, 2);
  assert.deepEqual([work.proofs, work.failures], [{}, {}]);
});

test('a passing clean proof forgets the failures of its gate', () => {
  const green = after(approved(), ['tests', run(1)], ['tests', run(1)], ['tests', run()], ['build', pass()]);
  assert.equal(green.failures.tests, undefined);
  assert.equal(gateStates(green, H2).tests, 'ready');
  assert.deepEqual(nextSessions(green, H2), ['build']);
  assert.equal(after(approved(), ['tests', run(1)], ['tests', run(0, H1, false)]).failures.tests, 1);
});

test('a merge gate waits while a blocking gate further up is not settled', () => {
  const done = after(reviewed(), ['e2e', pass()], ['pr', pass()]);
  assert.equal(gateStates(after(done, ['tests', run(1)]), H1).merge, 'waiting');
  assert.equal(gateStates({ ...done, proofs: { ...done.proofs, approve: undefined } }, H1).merge, 'waiting');
});

test('a non-blocking gate at the failure maximum is failed for good and settled', () => {
  const gates = {
    build: { by: 'session', mission: 'build' },
    lint: { by: 'command', run: 'lint', in: 'build', isBlocking: false },
    check: { by: 'session', mission: 'check', needs: ['build', 'lint'] },
  };
  const work = after(flowOf(gates), ['lint', run(1)], ['lint', run(1)], ['build', pass(H2)]);
  assert.deepEqual(gateStates(work, H2), { build: 'passed', lint: 'failed', check: 'ready' });
  assert.deepEqual(nextSessions(work, H2), ['check']);
  const running = { ...work, sessions: { build: {} } };
  assert.equal(gateStates(running, H2).lint, 'failed');
});

test('proofs are ordered as recorded, whatever their time stamps', () => {
  const same = (proof) => ({ ...proof, at: 1 });
  const red = after(built(), ['review', same(fail())]);
  const rebuilt = after({ ...red, proofs: { ...red.proofs, build: { ...red.proofs.build, at: 1 } } }, ['build', same(pass())]);
  assert.equal(gateStates(rebuilt, H1).build, 'passed');
  assert.equal(gateStates(rebuilt, H1).review, 'ready');
  const reopened = after(flowOf(SHIPPED.gates), ['plan', same(plan())], ['approve', same(developer())], ['build', same(pass())], ['review', same(fail())]);
  assert.equal(gateStates(reopened, H1).build, 'ready');
});

const mergeProof = () => ({ kind: 'merge', sha: H1, at: at() });
const readyToMerge = (policy) => ({ ...after(reviewed(), ['e2e', pass()], ['pr', pass()]), flow: { ...SHIPPED, ...(policy ? { merge: policy } : {}) } });

test('the merge policy defaults to ask', () => {
  assert.equal(mergePolicyOf(readyToMerge()), 'ask');
  assert.equal(mergePolicyOf(readyToMerge('never')), 'never');
});

test('a merge gate is ready under auto and held under ask and never', () => {
  assert.equal(gateStates(readyToMerge('auto'), H1).merge, 'ready');
  assert.equal(gateStates(readyToMerge('ask'), H1).merge, 'held');
  assert.equal(gateStates(readyToMerge('never'), H1).merge, 'held');
  assert.equal(gateStates(readyToMerge(), H1).merge, 'held');
  assert.equal(gateStates(approved(), H1).merge, 'waiting');
});

test('a merge proof passes the merge gate at any head and a skip skips it', () => {
  const work = after(readyToMerge('auto'), ['merge', mergeProof()]);
  assert.equal(gateStates(work, H2).merge, 'passed');
  assert.equal(gateStates(after(readyToMerge('never'), ['merge', skip()]), H1).merge, 'skipped');
  assert.deepEqual(heldGates(readyToMerge('ask')), []);
});

test('a merge proof clears the failures of its gate and is no failure', () => {
  const work = after({ ...readyToMerge('auto'), failures: { merge: 1 } }, ['merge', mergeProof()]);
  assert.equal(work.failures.merge, undefined);
  assert.equal(isFailure(mergeProof()), false);
});

test('a merge proof makes the dependants of the merge gate settle', () => {
  const work = flowOf({ merge: { by: 'merge' }, cleanup: { by: 'session', mission: 'cleanup', needs: ['merge'] } });
  assert.equal(gateStates(work, H1).cleanup, 'waiting');
  assert.equal(gateStates(after(work, ['merge', mergeProof()]), H1).cleanup, 'ready');
});

const lot = (id, touches, needs = []) => ({ id, needs, touches, folder: `/w/${id}`, branch: `b-${id}` });
const lotted = (lots, extra = {}) => ({ ...approved(), lots, flow: withIntegrate({ ...SHIPPED, maxParallel: 2 }), ...extra });
const split = () => lotted([lot('a', ['server/**']), lot('b', ['web/**'])]);
const HEADS = { work: H1, a: H1, b: H1 };
const builtLots = (work, ...ids) => after(work, ...ids.flatMap((id) => [[`tests@${id}`, run()], [`build@${id}`, pass()]]));

test('with several lots a per-lot gate has one instance per lot and a work gate keeps its id', () => {
  const states = gateStates(split(), HEADS);
  assert.deepEqual(Object.keys(states).filter((key) => key.includes('@')), ['build@a', 'build@b', 'tests@a', 'tests@b']);
  assert.equal(states['build@a'], 'ready');
  assert.equal(states.validate, 'waiting');
  assert.equal(states.approve, 'passed');
});

test('two independent lots open together, up to maxParallel', () => {
  assert.deepEqual(nextSessions(split(), HEADS), [{ gate: 'build', lot: 'a' }, { gate: 'build', lot: 'b' }]);
  assert.deepEqual(nextSessions(split(), HEADS, { maxParallel: 1 }), [{ gate: 'build', lot: 'a' }]);
  const three = lotted([lot('a', ['a/**']), lot('b', ['b/**']), lot('c', ['c/**'])]);
  assert.equal(nextSessions(three, { ...HEADS, c: H1 }).length, 2);
});

test('a lot whose session runs opens nothing twice and counts against the limit', () => {
  const running = { ...split(), sessions: { 'build@a': { pane: 'p', at: 1 } } };
  assert.deepEqual(nextSessions(running, HEADS), [{ gate: 'build', lot: 'b' }]);
  assert.equal(gateStates(running, HEADS)['build@a'], 'running');
  assert.equal(gateStates(running, HEADS)['tests@a'], 'running');
  assert.deepEqual(nextSessions(running, HEADS, { maxParallel: 1 }), []);
});

test('lots that touch the same files run one after the other', () => {
  const work = lotted([lot('a', ['server/**']), lot('b', ['server/flowwork.mjs'])]);
  assert.deepEqual(nextSessions(work, HEADS), [{ gate: 'build', lot: 'a' }]);
});

test('a lot that needs another waits for its build', () => {
  const work = lotted([lot('a', ['server/**']), lot('b', ['web/**'], ['a'])]);
  assert.equal(gateStates(work, HEADS)['build@b'], 'waiting');
  assert.deepEqual(nextSessions(work, HEADS), [{ gate: 'build', lot: 'a' }]);
  const done = builtLots(work, 'a');
  assert.equal(gateStates(done, HEADS)['build@b'], 'ready');
  assert.deepEqual(nextSessions(done, HEADS), [{ gate: 'build', lot: 'b' }]);
});

test('each lot is judged at its own head', () => {
  const work = builtLots(split(), 'a', 'b');
  assert.equal(gateStates(work, HEADS)['build@a'], 'passed');
  assert.equal(gateStates(work, { ...HEADS, a: H2 })['build@a'], 'ready');
  assert.equal(gateStates(work, { ...HEADS, a: H2 })['build@b'], 'passed');
});

test('validate waits for every build and for integrate', () => {
  const lots = split();
  assert.equal(gateStates(builtLots(lots, 'a'), HEADS).validate, 'waiting');
  const both = builtLots(lots, 'a', 'b');
  assert.equal(gateStates(both, HEADS).integrate, 'ready');
  assert.equal(gateStates(both, HEADS).validate, 'waiting');
  const merged = after(both, ['integrate', { kind: 'integrate', head: H1, lotHeads: { a: H1, b: H1 }, isClean: true, at: at() }]);
  assert.equal(gateStates(merged, HEADS).integrate, 'passed');
  assert.equal(gateStates(merged, HEADS).validate, 'ready');
  assert.deepEqual(nextSessions(merged, HEADS), [{ gate: 'validate', lot: null }]);
});

test('one lot failing leaves the proofs of the other and reopens only its own build', () => {
  const work = after(builtLots(split(), 'a', 'b'), ['tests@a', run(1)]);
  const states = gateStates(work, HEADS);
  assert.equal(states['build@a'], 'ready');
  assert.equal(states['tests@a'], 'failed');
  assert.equal(states['build@b'], 'passed');
  assert.equal(states['tests@b'], 'passed');
  assert.deepEqual(nextSessions(work, HEADS), [{ gate: 'build', lot: 'a' }]);
});

test('a lot failing twice holds the work and opens nothing', () => {
  const work = after(builtLots(split(), 'a'), ['tests@a', run(1)], ['build@a', pass()], ['tests@a', run(1)]);
  assert.equal(gateStates(work, HEADS)['tests@a'], 'held');
  assert.deepEqual(heldGates(work), ['tests@a']);
  assert.deepEqual(nextSessions(work, HEADS), []);
});

const validated = () => {
  const merged = after(builtLots(split(), 'a', 'b'), ['integrate', { kind: 'integrate', head: H1, lotHeads: { a: H1, b: H1 }, isClean: true, at: at() }]);
  return after(merged, ['validate', verdict('fail')]);
};

test('a work-level failure reopens the fix lot and nothing else', () => {
  const work = validated();
  const states = gateStates(work, HEADS);
  assert.equal(states['build@fix'], 'ready');
  assert.equal(states['build@a'], 'passed');
  assert.equal(states['build@b'], 'passed');
  assert.equal(states.validate, 'failed');
  assert.deepEqual(nextSessions(work, HEADS), [{ gate: 'build', lot: 'fix' }]);
});

test('the fix lot is absent until a work-level gate fails, and is judged at the work head', () => {
  assert.equal('build@fix' in gateStates(split(), HEADS), false);
  const fixed = after(validated(), ['tests@fix', run(0, H2)], ['build@fix', pass(H2)], ['integrate', { kind: 'integrate', head: H2, lotHeads: { a: H1, b: H1 }, isClean: true, at: at() }]);
  const heads = { ...HEADS, work: H2 };
  assert.equal(gateStates(fixed, heads)['build@fix'], 'passed');
  assert.equal(gateStates(fixed, heads).validate, 'ready');
  assert.deepEqual(nextSessions(fixed, heads), [{ gate: 'validate', lot: null }]);
});

test('the fix lot waits while a lot session runs', () => {
  const work = { ...validated(), sessions: { 'build@a': { pane: 'p', at: 1 } } };
  assert.equal(gateStates(work, HEADS)['build@fix'], 'waiting');
  assert.deepEqual(nextSessions(work, HEADS), []);
});

test('the fix lot waits while the caller reports a lot running', () => {
  assert.equal(gateStates(validated(), HEADS, { running: ['a'] })['build@fix'], 'waiting');
  assert.equal(gateStates(validated(), HEADS, { running: [] })['build@fix'], 'ready');
});

test('owedBy qualifies a per-lot session by its lot and leaves a work gate bare', () => {
  assert.deepEqual(owedBy(split(), 'build', 'a'), ['build@a', 'tests@a']);
  assert.deepEqual(owedBy(split(), 'validate', null), ['validate', 'review']);
  assert.deepEqual(owedBy(workOf(), 'build', 'a'), ['build', 'tests']);
});

test('a work with no lots opens the plan as a bare gate', () => {
  assert.deepEqual(nextSessions(workOf({ lots: [] }), H1), ['plan']);
});
