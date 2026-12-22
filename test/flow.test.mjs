import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateFlow, mergeFlows } from '../server/flow.mjs';

const flow = (gates, extra = {}) => ({ version: 1, gates, ...extra });
const build = { by: 'session' };
const oneError = (checked, pattern) => {
  const errors = validateFlow(checked);
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], pattern);
};
const layer = (content, isTrusted = true) => ({ name: 'layer', flow: content, isTrusted });

test('an unknown gate field is refused, naming the gate', () => {
  oneError(flow({ build: { ...build, retries: 2 } }), /build.*retries/);
});

test('an unknown by is refused, naming the gate', () => {
  oneError(flow({ build: { by: 'robot' } }), /build.*by/);
});

test('a needs cycle is refused once, naming its gates', () => {
  oneError(flow({ a: { by: 'session', needs: ['b'] }, b: { by: 'session', needs: ['a'] }, c: { by: 'session', needs: ['a'] } }), /a -> b -> a/);
});

test('a need naming no gate is refused', () => {
  oneError(flow({ build: { ...build, needs: ['constructor'] } }), /build.*constructor/);
});

test('a command gate without a run key is refused', () => {
  oneError(flow({ build, tests: { by: 'command', in: 'build' } }), /tests.*run/);
});

test('a run of null is valid', () => {
  assert.deepEqual(validateFlow(flow({ build, tests: { by: 'command', run: null, in: 'build' } })), []);
});

test('in naming a gate that opens no session is refused', () => {
  oneError(flow({ approve: { by: 'developer' }, pr: { by: 'agent', in: 'approve' } }), /pr.*approve/);
  oneError(flow({ pr: { by: 'agent', in: 'gone' } }), /pr.*gone/);
});

test('a gate that no session would run, or a session inside another, is refused', () => {
  oneError(flow({ pr: { by: 'agent' } }), /pr.*in/);
  oneError(flow({ build, check: { by: 'session', in: 'build' } }), /check.*in/);
});

test('a field of the wrong type is refused', () => {
  for (const [field, value] of [['per', 'team'], ['needs', 'build'], ['isBlocking', 'no'], ['skill', 3], ['run', 3]]) {
    oneError(flow({ build: { ...build, [field]: value } }), new RegExp(`build.*${field}`));
  }
});

test('a gate id that could leave a folder or a command line is refused', () => {
  oneError(flow({ '../x': build }), /\.\.\/x/);
});

test('a wrong shape or top-level value is reported, never thrown', () => {
  for (const [checked, pattern] of [
    [null, /object/],
    [[], /object/],
    [{ version: 1 }, /gates/],
    [flow([]), /gates/],
    [flow({ build: 'session' }), /build/],
    [{ version: 2, gates: {} }, /version/],
    [flow({}, { merge: 'yolo' }), /merge/],
    [flow({}, { maxParallel: 0 }), /maxParallel/],
    [flow({}, { roles: [] }), /roles/],
    [flow({}, { roles: { implementer: { agent: 'a', color: 'red' } } }), /implementer.*color/],
    [flow({}, { roles: { implementer: {} } }), /implementer.*agent/],
    [flow({}, { roles: { implementer: { agent: 'a'.repeat(65) } } }), /implementer.*agent/],
    [flow({}, { roles: 7 }), /roles/],
    [flow({}, { roles: { implementer: { agent: 'a', when: [{ touches: 3, agent: 'b' }] } } }), /implementer.*touches/],
    [flow({}, { roles: { implementer: { agent: 'a', when: [{ touches: 'x'.repeat(501), agent: 'b' }] } } }), /implementer.*touches/],
    [flow({}, { roles: { implementer: { agent: 'a', when: [{ touches: 'x', agent: '' }] } } }), /implementer.*agent/],
    [flow({}, { roles: { implementer: { agent: 'a', when: 'x' } } }), /implementer.*when/],
    [flow({}, { gate: {} }), /gate/],
  ]) oneError(checked, pattern);
});

test('a later layer replaces a gate whole', () => {
  const merged = mergeFlows([layer(flow({ build: { by: 'session', mission: 'build' } })), layer({ gates: { build: { by: 'developer' } } })]);
  assert.deepEqual(merged.gates, { build: { by: 'developer' } });
  assert.equal(merged.version, 1);
});

test('null removes a gate', () => {
  const merged = mergeFlows([layer(flow({ build, extra: build })), layer({ gates: { extra: null, never: null } })]);
  assert.deepEqual(merged.gates, { build });
});

test('a repo layer can only make merge stricter', () => {
  const over = (base, next, isTrusted) => mergeFlows([layer(flow({}, { merge: base })), layer({ merge: next }, isTrusted)]).merge;
  assert.equal(over('ask', 'auto', false), 'ask');
  assert.equal(over('ask', 'never', false), 'never');
  assert.equal(over('never', 'ask', false), 'never');
  assert.equal(over('ask', 'auto', true), 'auto');
  assert.equal(mergeFlows([layer({ merge: 'auto' }, false)]).merge, 'ask');
});

test('a mistake in a layer survives the merge', () => {
  const base = layer(flow({ build }));
  for (const [wrong, pattern] of [[[], /object/], [{ gates: [] }, /gates/], [{ merge: 'yolo' }, /merge/], [{ gate: {} }, /gate/]]) {
    oneError(mergeFlows([base, layer(wrong, false), layer({})]), pattern);
  }
});

test('the shipped default flow is valid and holds the whole list', () => {
  const shipped = JSON.parse(readFileSync(new URL('../flows/default.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateFlow(shipped), []);
  assert.deepEqual(Object.keys(shipped.gates), ['plan', 'approve', 'build', 'tests', 'validate', 'review', 'e2e', 'pr', 'merge']);
  assert.equal(shipped.gates.tests.run, null);
  assert.equal(shipped.merge, 'ask');
});

test('a repo layer cannot replace an unknown merge value', () => {
  for (const wrong of ['Never', null]) {
    const merged = mergeFlows([layer(flow({}, { merge: wrong })), layer({ merge: 'auto' }, false)]);
    assert.equal(merged.merge, wrong);
    oneError(merged, /merge/);
  }
});

test('a need or an in that is not a string is an error', () => {
  for (const wrong of [{ toString: null }, ['build'], 3]) {
    oneError(flow({ build, check: { ...build, needs: [wrong] } }), /check.*needs/);
    oneError(flow({ build, pr: { by: 'agent', in: wrong } }), /pr.*in must be/);
  }
});

test('more than 100 gates are refused before anything walks them', () => {
  const chain = (length) => flow(Object.fromEntries(Array.from({ length }, (_, i) => [`g${i}`, { ...build, needs: i + 1 < length ? [`g${i + 1}`] : [] }])));
  assert.deepEqual(validateFlow(chain(100)), []);
  oneError(chain(101), /100 gates/);
  oneError(chain(50000), /100 gates/);
});

test('a session gate waiting for a gate that runs inside it is refused', () => {
  const tests = { by: 'command', run: null, in: 'build' };
  oneError(flow({ build: { ...build, needs: ['tests'] }, tests }), /gate "build".*"tests"/);
  oneError(flow({ build: { ...build, needs: ['approve'] }, approve: { by: 'developer', needs: ['tests'] }, tests }), /gate "build".*"tests"/);
});

test('two sessions each waiting for a gate inside the other are refused', () => {
  const hosted = (host) => ({ by: 'agent', in: host });
  const errors = validateFlow(flow({ a: { ...build, needs: ['inB'] }, b: { ...build, needs: ['inA'] }, inA: hosted('a'), inB: hosted('b') }));
  assert.equal(errors.length, 2, errors.join('\n'));
});

test('a hosted gate may need its own session gate', () => {
  assert.deepEqual(validateFlow(flow({ e2e: build, pr: { by: 'agent', in: 'e2e', needs: ['e2e'] } })), []);
});

test('the shipped default names no agent of a particular project', () => {
  const { roles } = JSON.parse(readFileSync(new URL('../flows/default.json', import.meta.url), 'utf8'));
  assert.deepEqual(roles, { implementer: { agent: 'claudar-implementer' }, reviewer: { agent: 'claudar-reviewer' } });
});

const boundedErrors = (checked) => {
  const errors = validateFlow(checked);
  assert.ok(errors.length >= 1 && errors.length <= 20, `${errors.length} errors`);
  for (const error of errors) assert.ok(error.length < 500, `an error of ${error.length} characters`);
  return errors;
};
const long = 'a'.repeat(64_000);

test('an id holds 64 characters at most', () => {
  assert.deepEqual(validateFlow(flow({ ['a'.repeat(64)]: build })), []);
  oneError(flow({ ['a'.repeat(65)]: build }), /an id holds/);
});

test('a long id with a huge needs list stays small', () => {
  boundedErrors(flow({ [long]: { ...build, needs: Array(40_000).fill('x') } }));
});

test('a cycle through a long id, closed many times, stays small', () => {
  boundedErrors(flow({ a: { ...build, needs: [long] }, [long]: { ...build, needs: Array(30_000).fill('a') } }));
});

test('every string quoted from a file is cut, and the errors stop at twenty', () => {
  const unknown = Object.fromEntries(Array.from({ length: 100 }, (_, n) => [`${long.slice(0, 100)}${n}`, 1]));
  boundedErrors({ ...flow({ build }), ...unknown });
  boundedErrors(flow({ build: { ...build, ...unknown } }));
  boundedErrors(flow({ build: { ...build, needs: [long] }, tests: { by: 'command', run: null, in: long } }));
  boundedErrors(flow(Object.fromEntries(Array.from({ length: 90 }, (_, n) => [`g${n}`, { by: 'robot' }]))));
});

test('a run, skill, role or mission over 500 characters is refused, naming the gate', () => {
  for (const key of ['run', 'skill', 'role', 'mission']) {
    assert.deepEqual(validateFlow(flow({ build: { ...build, [key]: 'a'.repeat(500) } })), []);
    oneError(flow({ build: { ...build, [key]: 'a'.repeat(501) } }), new RegExp(`build.*${key}.*500`));
  }
});

test('an invisible character in a run, skill, role or mission is refused, without quoting the value', () => {
  for (const key of ['run', 'skill', 'role', 'mission']) {
    for (const hidden of ['\u202e', '\n', '\u200b', '\u2028', '\u2029', '\u0000']) {
      const errors = validateFlow(flow({ build: { ...build, [key]: `echo${hidden}secret` } }));
      assert.equal(errors.length, 1, errors.join('\n'));
      assert.match(errors[0], new RegExp(`build.*${key}.*invisible`));
      assert.ok(!errors[0].includes('secret'));
    }
  }
});

test('a gate named integrate is refused as reserved', () => {
  oneError(flow({ build, integrate: { by: 'session' } }), /integrate.*reserved/);
});

test('a role touches list holds 20 entries at most', () => {
  const touches = Array.from({ length: 21 }, (_, index) => `d${index}/**`);
  oneError(flow({}, { roles: { implementer: { agent: 'a', when: [{ touches, agent: 'b' }] } } }), /implementer.*touches/);
});
