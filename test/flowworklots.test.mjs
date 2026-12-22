import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { flowRoutes } from '../server/flowroutes.mjs';
import { createFlowWork } from '../server/flowwork.mjs';
import { addProof } from '../server/flowledger.mjs';
import { addWorktree, mergeBranch as realMergeBranch, readHead, readTip } from '../server/flowgit.mjs';
import { flowLaunchArgs } from '../server/orchestrator.mjs';
import { commit } from './helpers-gitrepo.mjs';

const shipped = JSON.parse(readFileSync(new URL('../flows/default.json', import.meta.url), 'utf8'));
const LOTS = [
  { id: 'api', repo: 'api', needs: [], touches: ['server/**'] },
  { id: 'page', repo: 'api', needs: [], touches: ['web/**'] },
];
const PLAN = 'docs/superpowers/plans/p';
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();

function lab({ lots = LOTS, maxParallel, addWorktreeFake, mergeBranchFake, files = {} } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'flowlots-'));
  const dir = join(home, 'api');
  mkdirSync(dir);
  execFileSync('git', ['init', '-q', dir]);
  commit(dir, {
    [`${PLAN}/spec.md`]: 's\n', [`${PLAN}/plan.md`]: '- [ ] a\n', [`${PLAN}/qa.md`]: 'q\n',
    ...(lots && { [`${PLAN}/lots.json`]: JSON.stringify(lots) }),
    ...Object.fromEntries((lots ?? []).filter((lot) => typeof lot?.id === 'string').map((lot) => [`${PLAN}/lots/${lot.id}.md`, 'lot\n'])),
    ...files,
  });
  const planFolder = join(dir, PLAN);
  const stateDir = join(home, 'state');
  const clock = { at: Date.parse('2026-12-17T10:00:00Z') };
  const state = {};
  const launches = [];
  const held = new Set();
  const rows = [{ pane: 'w0:o', sessionId: 'orch', cwd: '/x', status: 'working' }];
  const orchestrators = [{ id: 'o1', label: 'O', pane: 'w0:o', sessionId: 'orch', startedAt: 's1', children: [] }];
  const cards = [];
  const released = [];
  let panes = 0;
  const orchestrator = {
    list: () => orchestrators,
    rows: () => rows,
    folderOf: (repo) => (repo === 'api' ? dir : null),
    nameOf: () => 'O',
    isHeld: (folder) => held.has(folder),
    hasAgent: async () => false,
    startUnder: async (oid, options) => {
      launches.push(options);
      return { pane: `w9:p${++panes}` };
    },
    proposals: () => cards,
    addCard: (fields) => cards.push({ id: `p${cards.length}`, status: 'open', ...fields }),
    dropCard: (id) => { cards.find((c) => c.id === id).status = 'dropped'; },
    tell: () => {},
    release: (oid, pane) => released.push(pane),
    hasReport: () => false,
  };
  const flow = { ...shipped, ...(maxParallel && { maxParallel }), gates: { ...shipped.gates, tests: { by: 'command', run: 'node --test', in: 'build' } } };
  const build = () => createFlowWork({
    orchestrator, load: () => ({ flow, hasOwnLayer: false, untrusted: null, errors: [], unset: [] }), readHead, readTip,
    readRemote: async () => null, forgesOf: () => ({}), merger: {}, state, save: () => {}, stateDir, projectsHome: home,
    addWorktree: addWorktreeFake ?? addWorktree, ...(mergeBranchFake && { mergeBranch: (options) => mergeBranchFake(options, realMergeBranch) }), missionOptions: { dir: join(home, 'runtime'), conf: {} },
    now: () => clock.at, warn: (message) => { throw new Error(message); },
  });
  const engine = build();
  const work = () => state.flows[0];
  const seen = (pane) => { rows.push({ pane, sessionId: `s-${pane}`, cwd: dir, status: 'working' }); };
  const planProof = () => engine.proof('s-w9:p1', { gate: 'plan', kind: 'plan', head: git(dir, 'rev-parse', 'HEAD'), isClean: true, planFolder });
  // The plan session opens, proves the plan, then goes; the developer approves.
  async function planned() {
    await engine.startWork('o1', { repo: 'api', request: 'r' });
    seen('w9:p1');
    await engine.advance();
    await planProof();
    Object.assign(work(), addProof(work(), 'approve', { kind: 'developer', head: git(dir, 'rev-parse', 'HEAD'), isClean: true }));
    rows.splice(rows.findIndex((r) => r.pane === 'w9:p1'), 1);
    await engine.advance();
    clock.at += 31_000;
    await engine.advance();
  }
  const lotLaunches = () => launches.filter((launch) => launch.cwd !== dir);
  return { home, dir, engine, build, state, launches, held, rows, work, planned, planProof, seen, clock, stateDir, lotLaunches, cards, released };
}

test('a plan with two lots opens two sessions in two worktrees on their own branches', async () => {
  const { dir, home, planned, work, launches, stateDir } = lab();
  await planned();
  const branch = git(dir, 'branch', '--show-current');
  assert.deepEqual(work().lots.map(({ id, folder, branch: lotBranch }) => [id, folder, lotBranch]), LOTS.map(({ id }) => [id, join(home, '.worktrees', `api-${work().id}-${id}`), `${branch}-${id}`]));
  assert.ok('integrate' in work().flow.gates);
  const builds = launches.slice(1);
  assert.deepEqual(builds.map((launch) => launch.cwd), work().lots.map((lot) => lot.folder));
  assert.deepEqual(Object.keys(work().sessions), ['build@api', 'build@page']);
  for (const lot of work().lots) {
    assert.equal(git(lot.folder, 'branch', '--show-current'), lot.branch);
    assert.equal(git(lot.folder, 'rev-parse', 'HEAD'), git(dir, 'rev-parse', 'HEAD'));
    assert.ok(existsSync(join(stateDir, 'missions', `${work().id}-build-${lot.id}.md`)));
  }
});

test('the same pass after a restart opens nothing and creates no second worktree', async () => {
  const { dir, planned, build, rows, launches, work } = lab();
  await planned();
  for (const pane of ['w9:p2', 'w9:p3']) rows.push({ pane, sessionId: `s-${pane}`, cwd: dir, status: 'working' });
  const restarted = build();
  await restarted.advance();
  await restarted.advance();
  assert.equal(launches.length, 3);
  assert.equal(git(dir, 'worktree', 'list').split('\n').length, 3);
  assert.equal(Object.keys(work().sessions).length, 2);
});

test('a worktree left by a launch that failed afterwards is reused by the next one', async () => {
  let isFirst = true;
  const half = async (options) => {
    await addWorktree(options);
    if (isFirst && options.path.endsWith('-api')) {
      isFirst = false;
      throw new Error('cut');
    }
  };
  const { planned, work, engine, launches, dir } = lab({ addWorktreeFake: half });
  await planned();
  assert.equal(work().failures['build@api'], 1);
  await engine.advance();
  assert.deepEqual(Object.keys(work().sessions), ['build@page', 'build@api']);
  assert.equal(launches.length, 3);
  assert.equal(git(dir, 'worktree', 'list').split('\n').length, 3);
});

test('maxParallel 1 opens one lot session', async () => {
  const { planned, launches, work } = lab({ maxParallel: 1 });
  await planned();
  assert.equal(launches.length, 2);
  assert.deepEqual(Object.keys(work().sessions), ['build@api']);
});

test('a worktree failure counts against its own instance only and the other lot goes on', async () => {
  const failing = async (options) => {
    if (options.path.endsWith('-api')) throw new Error('disk full');
    return addWorktree(options);
  };
  const { planned, work, launches } = lab({ addWorktreeFake: failing });
  await planned();
  assert.deepEqual(Object.keys(work().failures), ['build@api']);
  assert.deepEqual(Object.keys(work().sessions), ['build@page']);
  assert.equal(launches.length, 2);
});

test('a lot whose folder is held waits and the other opens', async () => {
  const { planned, held, work, launches, engine } = lab();
  await planned();
  for (const key of Object.keys(work().sessions)) delete work().sessions[key];
  held.add(basename(work().lots[0].folder));
  launches.length = 0;
  await engine.advance();
  assert.deepEqual(launches.map((launch) => launch.cwd), [work().lots[1].folder]);
});

test('a gate session launches with the tools of its mission, the variadic flag last', async () => {
  const { planned, launches, home, stateDir } = lab();
  await planned();
  const options = { dir: join(home, 'runtime'), conf: {} };
  assert.deepEqual(launches[1].args, flowLaunchArgs(join(stateDir, 'missions'), 'build', options));
  const { args } = launches[1];
  assert.ok(args.includes('--agents'));
  const last = args.lastIndexOf('--allowedTools');
  assert.equal(args.length - last, 4);
  assert.deepEqual(args.slice(last + 1).map((arg) => arg.replace(/'/g, '')).slice(0, 2), ['Bash(claudar-report:*)', 'Bash(claudar-gate:*)']);
});

test('no lots.json opens one session as lot 1', async () => {
  const { planned, launches, work, dir } = lab({ lots: null });
  await planned();
  assert.equal(work().lots, undefined);
  assert.equal(launches.length, 2);
  assert.equal(launches[1].cwd, dir);
  assert.deepEqual(Object.keys(work().sessions), ['build']);
  assert.equal('integrate' in work().flow.gates, false);
});

test('one lot keeps the flow as it is and builds in its own worktree', async () => {
  const { planned, launches, work } = lab({ lots: [LOTS[0]] });
  await planned();
  assert.equal('integrate' in work().flow.gates, false);
  assert.deepEqual(Object.keys(work().sessions), ['build@api']);
  assert.equal(launches[1].cwd, work().lots[0].folder);
});

test('a lots.json that does not validate refuses the plan proof naming the lot', async () => {
  const { engine, seen, planProof, work } = lab({ lots: [{ ...LOTS[0], needs: ['ghost'] }] });
  await engine.startWork('o1', { repo: 'api', request: 'r' });
  seen('w9:p1');
  await engine.advance();
  await assert.rejects(planProof(), { code: 'plan_lots', message: /lot "api".*ghost/ });
  assert.equal(work().proofs.plan, undefined);
});

test('a lot file missing refuses the plan proof', async () => {
  const { engine, seen, planProof, dir } = lab({ lots: [LOTS[0]] });
  execFileSync('git', ['-C', dir, 'rm', '-q', `${PLAN}/lots/api.md`]);
  commit(dir, {});
  await engine.startWork('o1', { repo: 'api', request: 'r' });
  seen('w9:p1');
  await engine.advance();
  await assert.rejects(planProof(), { code: 'plan_lots', message: /lots\/api\.md is missing/ });
});

async function planSession({ engine, seen, rows }) {
  await engine.startWork('o1', { repo: 'api', request: 'r' });
  seen('w9:p1');
  await engine.advance();
  return rows;
}
const dropLotsFile = (dir) => {
  execFileSync('git', ['-C', dir, 'rm', '-q', `${PLAN}/lots.json`]);
  commit(dir, {});
};

test('a plan proof re-recorded without lots.json restores the plain flow', async () => {
  const context = lab();
  const { work, planProof, dir } = context;
  await planSession(context);
  const plain = JSON.stringify(work().flow);
  await planProof();
  assert.equal(work().lots.length, 2);
  assert.ok('integrate' in work().flow.gates);
  dropLotsFile(dir);
  await planProof();
  assert.equal(work().lots, undefined);
  assert.equal(JSON.stringify(work().flow), plain);
});

test('a plan proof without lots.json is refused once a lot worktree or session exists', async () => {
  const context = lab();
  const { work, planned, seen, dir, planProof } = context;
  await planned();
  dropLotsFile(dir);
  work().sessions.plan = { pane: 'w9:p1', sessionId: 's-w9:p1', at: new Date().toISOString(), seq: 0 };
  seen('w9:p1');
  await assert.rejects(planProof(), { code: 'plan_lots', message: /lot/ });
  assert.equal(work().lots.length, 2);
  assert.ok('integrate' in work().flow.gates);
});

test('a re-plan keeps a lot that is the same and refuses one whose branch moved', async () => {
  const context = lab();
  const { work, planProof, dir } = context;
  await planSession(context);
  await planProof();
  await planProof();
  assert.equal(work().lots.length, 2);
  git(dir, 'checkout', '-q', '-b', 'other');
  await assert.rejects(planProof(), { code: 'plan_lots', message: /lot "api".*branch/ });
  assert.match(work().lots[0].branch, /-api$/);
  assert.notEqual(work().branch, 'other');
});

test('a re-plan whose lot would take the branch of another lot is refused', async () => {
  const context = lab({ lots: [{ id: 'x-y', repo: 'api', needs: [], touches: ['a/**'] }] });
  const { work, planProof, dir } = context;
  await planSession(context);
  const first = git(dir, 'branch', '--show-current');
  await planProof();
  git(dir, 'checkout', '-q', '-b', `${first}-x`);
  execFileSync('git', ['-C', dir, 'rm', '-q', `${PLAN}/lots.json`, `${PLAN}/lots/x-y.md`]);
  commit(dir, { [`${PLAN}/lots.json`]: JSON.stringify([{ id: 'y', repo: 'api', needs: [], touches: ['a/**'] }]), [`${PLAN}/lots/y.md`]: 'lot\n' });
  await assert.rejects(planProof(), { code: 'plan_lots', message: /branch/ });
  assert.equal(work().lots[0].id, 'x-y');
});

const testsProof = (dir, over) => ({ gate: 'tests', kind: 'command', exitCode: 0, head: git(dir, 'rev-parse', 'HEAD'), isClean: true, ...over });

test('a lot session proves its own instance and cannot prove another lot\'s', async () => {
  const { planned, seen, engine, work, dir } = lab();
  await planned();
  seen('w9:p2');
  seen('w9:p3');
  await engine.advance();
  assert.deepEqual(await engine.proof('s-w9:p2', testsProof(dir)), { state: 'passed', owed: ['build'] });
  assert.ok(work().proofs['tests@api']);
  assert.equal(work().proofs.tests, undefined);
  await assert.rejects(engine.proof('s-w9:p2', testsProof(dir, { gate: 'tests@page' })), { code: 'not_yours' });
  await engine.proof('s-w9:p3', testsProof(dir));
  assert.ok(work().proofs['tests@page']);
  await engine.proof('s-w9:p3', testsProof(dir, { gate: 'tests@page', exitCode: 1 }));
  assert.equal(work().failures['tests@page'], 1);
  assert.equal(work().failures['tests@api'], undefined);
});

test('command gives each lot its worktree', async () => {
  const { planned, seen, engine, work } = lab();
  await planned();
  seen('w9:p2');
  seen('w9:p3');
  await engine.advance();
  assert.equal(engine.command('s-w9:p2', 'tests').cwd, work().lots[0].folder);
  assert.equal(engine.command('s-w9:p3', 'tests').cwd, work().lots[1].folder);
  assert.equal(engine.command('s-w9:p3', 'tests').run, 'node --test');
  await assert.rejects(async () => engine.command('s-w9:p3', 'tests@api'), { code: 'not_yours' });
});

test('show names the lot of the caller and its worktree', async () => {
  const { planned, seen, engine, work } = lab();
  await planned();
  seen('w9:p3');
  await engine.advance();
  const shown = await engine.show('s-w9:p3');
  assert.equal(shown.lot, 'page');
  assert.equal(shown.cwd, work().lots[1].folder);
  assert.equal(shown.sessionGate, 'build');
});

test('a lot session ending without its proofs counts one failure on its instance only', async () => {
  const { planned, seen, rows, clock, engine, work, released } = lab();
  await planned();
  seen('w9:p2');
  seen('w9:p3');
  await engine.advance();
  rows.splice(rows.findIndex((r) => r.pane === 'w9:p2'), 1);
  await engine.advance();
  clock.at += 31_000;
  await engine.advance();
  assert.deepEqual(work().failures, { 'build@api': 1 });
  assert.ok(work().sessions['build@page']);
  assert.ok(released.includes('w9:p2'));
});

test('a lot session ending with its proofs at its own head counts no failure', async () => {
  const { planned, seen, rows, clock, engine, work, dir } = lab();
  await planned();
  seen('w9:p2');
  await engine.advance();
  await engine.proof('s-w9:p2', testsProof(dir));
  await engine.proof('s-w9:p2', { gate: 'build', kind: 'verdict', verdict: 'pass', text: 'ok', head: git(dir, 'rev-parse', 'HEAD'), isClean: true });
  rows.splice(rows.findIndex((r) => r.pane === 'w9:p2'), 1);
  await engine.advance();
  clock.at += 31_000;
  await engine.advance();
  assert.deepEqual(work().failures, {});
});

test('the plan proof is refused plan_lots through the route', async () => {
  const context = lab({ lots: [{ ...LOTS[0], needs: ['ghost'] }] });
  await planSession(context);
  const route = flowRoutes({ engine: context.engine })['POST /flow/proof'];
  const body = { sessionId: 's-w9:p1', gate: 'plan', kind: 'plan', head: git(context.dir, 'rev-parse', 'HEAD'), isClean: true, planFolder: join(context.dir, PLAN) };
  await assert.rejects(route({ body }), { code: 'plan_lots', message: /ghost/ });
});

test('status lists each instance with its lot, a work gate with none', async () => {
  const { planned, engine, work } = lab();
  await planned();
  const { gates } = await engine.status('o1', work().id);
  assert.deepEqual(gates.filter((g) => g.id === 'build'), [
    { id: 'build', lot: 'api', state: 'running', by: 'session' },
    { id: 'build', lot: 'page', state: 'running', by: 'session' },
  ]);
  assert.deepEqual(gates.find((g) => g.id === 'plan'), { id: 'plan', lot: null, state: 'passed', by: 'session' });
  assert.ok(gates.some((g) => g.id === 'tests' && g.lot === 'api'));
});

test('stop with two lot sessions running releases both once they end and opens nothing', async () => {
  const { planned, seen, rows, clock, engine, work, released, launches } = lab();
  await planned();
  seen('w9:p2');
  seen('w9:p3');
  await engine.advance();
  await engine.stop('o1', work().id);
  rows.splice(rows.findIndex((r) => r.pane === 'w9:p2'), 1);
  rows.splice(rows.findIndex((r) => r.pane === 'w9:p3'), 1);
  await engine.advance();
  clock.at += 31_000;
  await engine.advance();
  assert.deepEqual(work().sessions, {});
  assert.deepEqual(released.filter((pane) => pane !== 'w9:p1').sort(), ['w9:p2', 'w9:p3']);
  assert.equal(launches.length, 3);
  assert.deepEqual(work().failures, {});
});

const mergesOf = (dir) => Number(git(dir, 'rev-list', '--merges', '--count', 'HEAD'));

async function built(context, files = {}, beforeIntegrate = () => {}) {
  const { planned, seen, engine, work, rows, clock } = context;
  await planned();
  seen('w9:p2');
  seen('w9:p3');
  await engine.advance();
  for (const [index, lot] of work().lots.entries()) {
    commit(lot.folder, files[lot.id] ?? { [`${lot.id}.txt`]: `${lot.id}\n` });
    const head = git(lot.folder, 'rev-parse', 'HEAD');
    await engine.proof(`s-w9:p${index + 2}`, testsProof(lot.folder, { head }));
    await engine.proof(`s-w9:p${index + 2}`, { gate: 'build', kind: 'verdict', verdict: 'pass', text: 'ok', head, isClean: true });
  }
  rows.splice(rows.findIndex((r) => r.pane === 'w9:p2'), 1);
  rows.splice(rows.findIndex((r) => r.pane === 'w9:p3'), 1);
  beforeIntegrate(context);
  await engine.advance();
  clock.at += 31_000;
  await engine.advance();
}

test('two clean lots are merged once into the work branch and validate opens', async () => {
  const context = lab();
  await built(context);
  const { dir, work, launches } = context;
  assert.equal(mergesOf(dir), 2);
  for (const lot of work().lots) execFileSync('git', ['-C', dir, 'merge-base', '--is-ancestor', lot.branch, 'HEAD']);
  assert.equal(work().proofs.integrate.kind, 'integrate');
  assert.equal(launches.at(-1).title, 'validate · api');
  assert.equal(launches.at(-1).cwd, dir);
});

test('a restart after the merge merges nothing twice, even when the proof was not saved', async () => {
  const context = lab();
  await built(context);
  const { dir, work, build } = context;
  const seq = work().proofs.integrate.seq;
  const restarted = build();
  await restarted.advance();
  assert.equal(mergesOf(dir), 2);
  assert.equal(work().proofs.integrate.seq, seq);
  delete work().proofs.integrate;
  work().sessions = {};
  await restarted.advance();
  assert.equal(mergesOf(dir), 2);
  assert.ok(work().proofs.integrate);
});

test('a fix commit on the work branch after the merge does not merge the lots again', async () => {
  const context = lab();
  await built(context);
  const { dir, engine } = context;
  commit(dir, { 'fix.txt': 'fix\n' });
  await engine.advance();
  assert.equal(mergesOf(dir), 2);
});

test('two lots ticking adjacent lines of plan.md integrate with no card', async () => {
  const tracker = `${PLAN}/plan.md`;
  const context = lab({ files: { [tracker]: '- [ ] a\n- [ ] b\n- [ ] c\n' } });
  await built(context, { api: { [tracker]: '- [x] a\n- [ ] b\n- [ ] c\n' }, page: { [tracker]: '- [ ] a\n- [x] b\n- [ ] c\n' } });
  const { dir, work, cards } = context;
  assert.equal(work().proofs.integrate.kind, 'integrate');
  assert.equal(cards.filter((card) => card.status === 'open' && card.gate === 'integrate').length, 0);
  assert.equal(readFileSync(join(dir, tracker), 'utf8'), '- [x] a\n- [x] b\n- [ ] c\n');
});

test('a conflict leaves the folder clean with one card naming the files, and the retry goes on', async () => {
  const context = lab();
  await built(context, { api: { 'c.txt': 'api\n' }, page: { 'c.txt': 'page\n' } });
  const { dir, work, cards, engine, launches } = context;
  assert.equal(git(dir, 'status', '--porcelain'), '');
  assert.equal(work().proofs.integrate.verdict, 'fail');
  const open = cards.filter((card) => card.status === 'open');
  assert.deepEqual(open.map((card) => [card.gate, card.detail]), [['integrate', 'c.txt']]);
  assert.equal(launches.some((launch) => launch.title === 'validate · api'), false);
  await engine.advance();
  assert.equal(cards.filter((card) => card.status === 'open').length, 1);
  assert.equal(mergesOf(dir), 1);
  try { git(dir, 'merge', '--no-ff', '--no-edit', work().lots[1].branch); } catch { /* the conflict is the point */ }
  commit(dir, { 'c.txt': 'both\n' });
  engine.resolveCard(open[0], 'send');
  await engine.advance();
  assert.equal(work().proofs.integrate.kind, 'integrate');
  assert.equal(launches.at(-1).title, 'validate · api');
});

test('validate failing opens fix in the work folder and then validate again', async () => {
  const context = lab();
  await built(context);
  const { dir, work, engine, seen, launches, rows, clock } = context;
  const at = () => git(dir, 'rev-parse', 'HEAD');
  const validate = launches.length;
  seen(`w9:p${validate}`);
  await engine.advance();
  await engine.proof(`s-w9:p${validate}`, { gate: 'validate', kind: 'verdict', verdict: 'fail', text: 'broken', head: at(), isClean: true });
  rows.splice(rows.findIndex((r) => r.pane === `w9:p${validate}`), 1);
  await engine.advance();
  clock.at += 31_000;
  await engine.advance();
  const fix = launches.at(-1);
  assert.equal(fix.title, 'build@fix · api');
  assert.equal(fix.cwd, dir);
  seen(`w9:p${launches.length}`);
  await engine.advance();
  commit(dir, { 'fix.txt': 'fix\n' });
  await engine.proof(`s-w9:p${launches.length}`, testsProof(dir, { gate: 'tests' }));
  await engine.proof(`s-w9:p${launches.length}`, { gate: 'build', kind: 'verdict', verdict: 'pass', text: 'ok', head: at(), isClean: true });
  rows.splice(rows.findIndex((r) => r.pane === `w9:p${launches.length}`), 1);
  await engine.advance();
  clock.at += 31_000;
  await engine.advance();
  assert.equal(launches.at(-1).title, 'validate · api');
  assert.equal(mergesOf(dir), 2);
  assert.ok(work().proofs.integrate);
});

test('a dirty work folder counts a failure on integrate and merges nothing', async () => {
  const context = lab();
  await built(context, {}, ({ dir }) => writeFileSync(join(dir, 'stray.txt'), 'x\n'));
  const { dir, work } = context;
  assert.equal(mergesOf(dir), 0);
  assert.ok(work().failures.integrate >= 1);
  assert.equal(work().proofs.integrate, undefined);
});

test('a tree left dirty by the merge records no integrate proof', async () => {
  const mergeBranchFake = async (options, merge) => {
    const result = await merge(options);
    writeFileSync(join(options.folder, 'stray.txt'), 'x\n');
    return result;
  };
  const context = lab({ mergeBranchFake });
  await built(context);
  const { work } = context;
  assert.equal(work().proofs.integrate, undefined);
  assert.ok(work().failures.integrate >= 1);
});

test('a work stopped between two lot merges merges no further lot', async () => {
  const context = lab({ mergeBranchFake: async (options, merge) => {
    const result = await merge(options);
    context.work().isStopped = true;
    return result;
  } });
  await built(context);
  assert.equal(mergesOf(context.dir), 1);
  assert.equal(context.work().proofs.integrate, undefined);
});

test('a re-plan dropping a lot whose worktree exists is refused naming the lot', async () => {
  const context = lab();
  const { work, planProof, dir, planned } = context;
  await planned();
  execFileSync('git', ['-C', dir, 'rm', '-q', `${PLAN}/lots/page.md`]);
  commit(dir, { [`${PLAN}/lots.json`]: JSON.stringify([LOTS[0]]) });
  work().sessions.plan = { pane: 'w9:p1', sessionId: 's-w9:p1', at: new Date().toISOString(), seq: 0 };
  context.seen('w9:p1');
  await assert.rejects(planProof(), { code: 'plan_lots', message: /lot "page"/ });
  assert.equal(work().lots.length, 2);
});

test('each lot session reads a mission with its lot, roles and worktree', async () => {
  const context = lab({ files: { '.claude/rules/server.md': '---\npaths:\n  - server/**\n---\nr\n', [`${PLAN}/contract.md`]: 'c\n' } });
  await context.planned();
  const { work, stateDir } = context;
  const lot = work().lots.find((entry) => entry.id === 'api');
  const text = readFileSync(join(stateDir, 'missions', `${work().id}-build-api.md`), 'utf8');
  for (const part of ['Lot: api', join(lot.folder, PLAN, 'lots/api.md'), join(lot.folder, PLAN, 'contract.md'), join(lot.folder, '.claude/rules/server.md'), 'Implementer: claudar-implementer', `Work in ${lot.folder} on branch ${lot.branch}`]) assert.ok(text.includes(part), part);
  assert.equal(text.includes('web.md'), false);
});

test('stop with two lot sessions whose panes are gone leaves no row after one later tick', async () => {
  const { planned, seen, rows, clock, engine, work, released } = lab();
  await planned();
  seen('w9:p2');
  seen('w9:p3');
  await engine.advance();
  await engine.stop('o1', work().id);
  rows.splice(rows.findIndex((r) => r.pane === 'w9:p2'), 1);
  rows.splice(rows.findIndex((r) => r.pane === 'w9:p3'), 1);
  clock.at += 120_000;
  await engine.advance();
  clock.at += 120_000;
  await engine.advance();
  assert.deepEqual(work().sessions, {});
  assert.deepEqual(released.filter((pane) => pane !== 'w9:p1').sort(), ['w9:p2', 'w9:p3']);
});
