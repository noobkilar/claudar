import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../bin/claudar-gate', import.meta.url));

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8', stdio: 'pipe' }).trim();
const commit = (repo, message) => {
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', message, '--allow-empty');
  return git(repo, 'rev-parse', 'HEAD');
};

// A repository whose last commit only touches the plan folder.
function machine() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'gate-cli-')));
  const state = join(root, 'state');
  mkdirSync(join(state, 'claudar'), { recursive: true });
  writeFileSync(join(state, 'claudar', 'secret'), 'sekret\n');
  const repo = join(root, 'repo');
  const planFolder = join(repo, 'docs', 'plan');
  mkdirSync(join(repo, 'src'), { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'src', 'a.js'), 'a\n');
  const codeHead = commit(repo, 'code');
  mkdirSync(planFolder, { recursive: true });
  writeFileSync(join(planFolder, 'plan.md'), 'plan\n');
  const planHead = commit(repo, 'plan');
  return { root, state, repo, planFolder, codeHead, planHead };
}

const envOf = (m, port, over) => ({ ...process.env, XDG_STATE_HOME: m.state, CLAUDAR_PORT: String(port), CLAUDE_CODE_SESSION_ID: 'abc', ...over });

const run = (args, env, cwd) => new Promise((resolve) => {
  execFile(process.execPath, [CLI, ...args], { env, cwd, timeout: 60_000 }, (err, stdout, stderr) => resolve({ code: err?.code ?? 0, stdout, stderr }));
});

async function stub(t, m, { command = 'true', answers = {} } = {}) {
  const posts = [];
  const defaults = {
    '/flow/command': () => ({ json: { run: command, cwd: m.repo, planFolder: m.planFolder } }),
    '/flow/proof': (body) => ({ json: { state: body.exitCode || body.verdict === 'fail' ? 'failed' : 'passed', owed: ['review'] } }),
    '/flow/show': () => ({ json: { gates: [{ id: 'tests', state: 'ready', by: 'command' }], cwd: m.repo, planFolder: m.planFolder, sessionGate: 'plan' } }),
  };
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    posts.push({ route: req.url, secret: req.headers['x-claudar-secret'], origin: req.headers.origin, body });
    const answer = (answers[req.url] ?? defaults[req.url])(body, server);
    // No answer at all, as when Claudar hangs or restarts.
    if (!answer) return req.socket.destroy();
    const { status = 200, json } = answer;
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  return { posts, port, env: envOf(m, port), proofs: () => posts.filter((p) => p.route === '/flow/proof').map((p) => p.body) };
}

const logOf = (stdout) => stdout.match(/^log: (.+)$/m)[1];

test('run executes the held command in cwd and posts its proof', async (t) => {
  const m = machine();
  const s = await stub(t, m, { command: 'pwd; echo "$0 and err" >&2' });
  const answer = await run(['run', 'tests'], s.env, join(m.repo, 'src'));
  assert.equal(answer.code, 0, answer.stderr);
  const logPath = logOf(answer.stdout);
  assert.equal(readFileSync(logPath, 'utf8'), `${m.repo}\n/bin/sh and err\n`);
  assert.doesNotMatch(answer.stdout, /and err/);
  assert.match(answer.stdout, /gate tests: passed \(exit 0\), owed: review/);
  assert.deepEqual(s.posts.map((p) => [p.route, p.secret, p.origin]), [
    ['/flow/command', 'sekret', `http://127.0.0.1:${s.port}`],
    ['/flow/proof', 'sekret', `http://127.0.0.1:${s.port}`],
  ]);
  assert.deepEqual(s.posts[0].body, { sessionId: 'abc', gate: 'tests' });
  assert.deepEqual(s.proofs(), [{ sessionId: 'abc', gate: 'tests', kind: 'command', exitCode: 0, head: m.codeHead, isClean: true, logPath }]);
});

test('the command writes to /dev/stdout and /dev/stderr as in a shell', async (t) => {
  const m = machine();
  const s = await stub(t, m, { command: 'echo a > /dev/stderr && echo b > /dev/stdout && echo c | tee /dev/stderr' });
  const answer = await run(['run', 'tests'], s.env, m.repo);
  assert.equal(answer.code, 0, answer.stderr);
  assert.equal(readFileSync(logOf(answer.stdout), 'utf8'), 'a\nb\nc\nc\n');
  assert.equal(s.proofs()[0].exitCode, 0);
});

test('a command killed by a signal is recorded as 128 and its number', async (t) => {
  const m = machine();
  const s = await stub(t, m, { command: 'kill -TERM $$' });
  await run(['run', 'tests'], s.env, m.repo);
  assert.equal(s.proofs()[0].exitCode, 143);
});

test('head and isClean are read once the command has run', async (t) => {
  const m = machine();
  const s = await stub(t, m, { command: 'echo b > src/b.js' });
  await run(['run', 'tests'], s.env, m.repo);
  assert.equal(s.proofs()[0].isClean, false);
});

test('run posts a failing exit code and exits 1', async (t) => {
  const m = machine();
  const s = await stub(t, m, { command: 'exit 3' });
  const answer = await run(['run', 'tests'], s.env, m.repo);
  assert.equal(answer.code, 1);
  assert.equal(s.proofs()[0].exitCode, 3);
  assert.match(answer.stdout, /gate tests: failed \(exit 3\)/);
});

const isAlive = (pid) => {
  try {
    // A killed process nobody has reaped yet still answers a signal.
    return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return false;
  }
};

async function assertDies(pid) {
  for (let i = 0; i < 100 && isAlive(pid); i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(isAlive(pid), false, `process ${pid} still runs`);
}

async function pidIn(path) {
  for (let i = 0; i < 200; i += 1) {
    if (existsSync(path) && readFileSync(path, 'utf8').endsWith('\n')) return Number(readFileSync(path, 'utf8'));
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`no pid in ${path}`);
}

const HANG = (pidFile) => `sleep 300 & echo $! > ${pidFile}; wait`;

test('a command over its time is killed with its whole process group', async (t) => {
  const m = machine();
  const pidFile = join(m.root, 'pid');
  const s = await stub(t, m, { command: HANG(pidFile) });
  const answer = await run(['run', 'tests'], { ...s.env, CLAUDAR_GATE_TIMEOUT_MS: '1000' }, m.repo);
  assert.equal(answer.code, 1);
  assert.equal(s.proofs()[0].exitCode, 124);
  assert.match(answer.stderr, /killed/);
  await assertDies(await pidIn(pidFile));
});

test('what the command leaves running is killed with it', async (t) => {
  const m = machine();
  const pidFile = join(m.root, 'pid');
  const s = await stub(t, m, { command: `sleep 300 & echo $! > ${pidFile}` });
  const answer = await run(['run', 'tests'], s.env, m.repo);
  assert.equal(answer.code, 0, answer.stderr);
  await assertDies(await pidIn(pidFile));
});

test('a killed claudar-gate takes the process group along and posts nothing', async (t) => {
  const m = machine();
  const pidFile = join(m.root, 'pid');
  const s = await stub(t, m, { command: HANG(pidFile) });
  const child = spawn(process.execPath, [CLI, 'run', 'tests'], { env: s.env, cwd: m.repo, stdio: 'ignore' });
  const exited = new Promise((resolve) => child.on('exit', resolve));
  const pid = await pidIn(pidFile);
  child.kill('SIGTERM');
  assert.equal(await exited, 1);
  await assertDies(pid);
  assert.deepEqual(s.proofs(), []);
});

test('run from a folder outside cwd runs nothing', async (t) => {
  const m = machine();
  const ran = join(m.root, 'ran');
  const s = await stub(t, m, { command: `touch ${ran}` });
  for (const folder of [m.root, join(m.root, 'state')]) {
    const answer = await run(['run', 'tests'], s.env, folder);
    assert.equal(answer.code, 1);
    assert.match(answer.stderr, /outside/);
  }
  assert.equal(existsSync(ran), false);
  assert.deepEqual(s.proofs(), []);
});

test('a refused command runs nothing and says why', async (t) => {
  const m = machine();
  const s = await stub(t, m, { answers: { '/flow/command': () => ({ status: 400, json: { code: 'not_yours', message: 'gate tests is not this session\'s' } }) } });
  const answer = await run(['run', 'tests'], s.env, m.repo);
  assert.equal(answer.code, 1);
  assert.match(answer.stderr, /not this session's/);
  assert.deepEqual(s.proofs(), []);
});

test('a refused proof exits 1 with its message', async (t) => {
  const m = machine();
  const s = await stub(t, m, { answers: { '/flow/proof': () => ({ status: 400, json: { code: 'dirty', message: 'commit before proving' } }) } });
  const answer = await run(['run', 'tests'], s.env, m.repo);
  assert.equal(answer.code, 1);
  assert.match(answer.stderr, /commit before proving/);
});

test('extra or missing arguments are refused before anything is asked', async (t) => {
  const m = machine();
  const s = await stub(t, m);
  for (const args of [[], ['run'], ['run', 'tests', 'extra'], ['run', 'tests', '--', 'touch x'], ['pass', 'review'], ['fail', 'review', 'a', 'b'], ['plan'], ['show', 'x'], ['check'], ['check', 'a', 'b'], ['toString']]) {
    const answer = await run(args, s.env, m.repo);
    assert.equal(answer.code, 1, args.join(' '));
    assert.match(answer.stderr, /usage: claudar-gate/, args.join(' '));
  }
  const outsideSession = await run(['show'], { ...s.env, CLAUDE_CODE_SESSION_ID: '' }, m.repo);
  assert.equal(outsideSession.code, 1);
  assert.deepEqual(s.posts, []);
});

test('pass and fail post the file as the verdict, at the head of the gate folder', async (t) => {
  const m = machine();
  const s = await stub(t, m);
  const file = join(m.root, 'verdict.txt');
  writeFileSync(file, 'no blocking finding\n');
  const passed = await run(['pass', 'review', file], s.env, m.repo);
  assert.equal(passed.code, 0, passed.stderr);
  const failed = await run(['fail', 'review', file], s.env, m.repo);
  assert.equal(failed.code, 1);
  assert.match(failed.stdout, /gate review: failed/);
  const verdict = { sessionId: 'abc', gate: 'review', kind: 'verdict', text: 'no blocking finding', head: m.codeHead, isClean: true };
  assert.deepEqual(s.proofs(), [{ ...verdict, verdict: 'pass' }, { ...verdict, verdict: 'fail' }]);
});

test('a verdict is a short regular file under the temporary folder', async (t) => {
  const m = machine();
  const s = await stub(t, m);
  const outside = fileURLToPath(new URL('../package.json', import.meta.url));
  symlinkSync(outside, join(m.root, 'link'));
  writeFileSync(join(m.root, 'long'), 'x'.repeat(601));
  writeFileSync(join(m.root, 'empty'), ' \n');
  for (const [file, message] of [[outside, /scratchpad/], [join(m.root, 'link'), /scratchpad/], [m.root, /scratchpad/], [join(m.root, 'absent'), /cannot read/], [join(m.root, 'long'), /600 characters/], [join(m.root, 'empty'), /600 characters/]]) {
    const answer = await run(['pass', 'review', file], s.env, m.repo);
    assert.equal(answer.code, 1, file);
    assert.match(answer.stderr, message);
  }
  assert.deepEqual(s.posts, []);
});

test('plan posts the folder for the plan gate of this session', async (t) => {
  const m = machine();
  const s = await stub(t, m);
  const answer = await run(['plan', 'docs/plan'], s.env, m.repo);
  assert.equal(answer.code, 0, answer.stderr);
  assert.deepEqual(s.proofs(), [{ sessionId: 'abc', gate: 'plan', kind: 'plan', planFolder: m.planFolder, head: m.codeHead, isClean: true }]);
  const absent = await run(['plan', 'docs/absent'], s.env, m.repo);
  assert.equal(absent.code, 1);
  assert.equal(s.proofs().length, 1);
});

test('plan runs no git command in another repository, whose config could run one', async (t) => {
  const m = machine();
  const s = await stub(t, m);
  const foreign = join(m.repo, 'vendor', 'dep');
  const marker = join(m.root, 'ran');
  mkdirSync(foreign, { recursive: true });
  git(foreign, 'init', '-q');
  commit(foreign, 'x');
  git(foreign, 'config', 'core.fsmonitor', `touch ${marker};`);
  const answer = await run(['plan', foreign], s.env, m.repo);
  assert.equal(answer.code, 1);
  assert.match(answer.stderr, /repository/);
  assert.equal(existsSync(marker), false);
  assert.deepEqual(s.proofs(), []);
});

const COMMIT = 'git add -A && git -c user.name=t -c user.email=t@t commit -qm during';

test('a command that moves HEAD records no pass', async (t) => {
  const m = machine();
  const s = await stub(t, m, { command: `echo b > src/b.js && ${COMMIT}` });
  const answer = await run(['run', 'tests'], s.env, m.repo);
  assert.equal(answer.code, 1);
  assert.match(answer.stderr, /not recorded.*HEAD moved/);
  assert.deepEqual(s.proofs(), []);
});

test('a tree dirty at the start records no pass, even left clean', async (t) => {
  const m = machine();
  writeFileSync(join(m.repo, 'src', 'untracked.js'), 'x\n');
  const s = await stub(t, m, { command: 'rm src/untracked.js' });
  const answer = await run(['run', 'tests'], s.env, m.repo);
  assert.equal(answer.code, 1);
  assert.match(answer.stderr, /not recorded.*uncommitted/);
  assert.deepEqual(s.proofs(), []);
});

test('a failure is recorded whatever moved', async (t) => {
  const m = machine();
  writeFileSync(join(m.repo, 'src', 'untracked.js'), 'x\n');
  const s = await stub(t, m, { command: `${COMMIT}; exit 3` });
  const answer = await run(['run', 'tests'], s.env, m.repo);
  assert.equal(answer.code, 1);
  assert.deepEqual(s.proofs().map((p) => p.exitCode), [3]);
});

test('the log stays bounded while a command floods, and keeps its start and its end', async (t) => {
  const m = machine();
  const flag = join(m.root, 'flooded');
  const s = await stub(t, m, { command: `echo START; head -c 2000000 /dev/zero | tr '\\0' x; echo; echo END >&2; touch ${flag}; sleep 2` });
  const child = spawn(process.execPath, [CLI, 'run', 'tests'], { env: { ...s.env, CLAUDAR_GATE_LOG_BYTES: '1000' }, cwd: m.repo });
  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  const closed = new Promise((resolve) => child.on('close', resolve));
  for (let i = 0; i < 200 && !existsSync(flag); i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(statSync(logOf(stdout)).size <= 500);
  assert.equal(await closed, 0);
  const log = readFileSync(logOf(stdout), 'utf8');
  assert.ok(log.length <= 1100, `${log.length}`);
  assert.match(log, /^START\n/);
  assert.match(log, /bytes cut/);
  assert.match(log, /x\nEND\n$/);
});

test('a process that left the group cannot hold claudar-gate open', async (t) => {
  const m = machine();
  const pidFile = join(m.root, 'pid');
  const s = await stub(t, m, { command: `setsid sh -c 'echo $$ > ${pidFile}; exec sleep 300' & sleep 1` });
  t.after(async () => process.kill(await pidIn(pidFile), 'SIGKILL'));
  const answer = await run(['run', 'tests'], s.env, m.repo);
  assert.equal(answer.code, 0, answer.stderr);
});

const fast = (s) => ({ ...s.env, CLAUDAR_GATE_RETRY_MS: '10' });
const unanswered = (times) => {
  let left = times;
  return (body) => (left-- > 0 ? null : { json: { state: body.exitCode ? 'failed' : 'passed', owed: [] } });
};

test('a pass left unanswered is sent again', async (t) => {
  const m = machine();
  const s = await stub(t, m, { answers: { '/flow/proof': unanswered(2) } });
  const answer = await run(['run', 'tests'], fast(s), m.repo);
  assert.equal(answer.code, 0, answer.stderr);
  assert.equal(s.proofs().length, 3);
});

test('an unanswered proof does not claim that nothing was recorded', async (t) => {
  const m = machine();
  const s = await stub(t, m, { answers: { '/flow/proof': () => null } });
  const answer = await run(['run', 'tests'], fast(s), m.repo);
  assert.equal(answer.code, 2);
  assert.match(answer.stderr, /may or may not be recorded/);
  assert.doesNotMatch(answer.stderr, /nothing was recorded/);
  assert.equal(s.proofs().length, 5);
});

test('a failure left unanswered is not sent twice: the gate would count it twice', async (t) => {
  const m = machine();
  const s = await stub(t, m, { command: 'exit 3', answers: { '/flow/proof': () => null } });
  const answer = await run(['run', 'tests'], fast(s), m.repo);
  assert.equal(answer.code, 2);
  assert.match(answer.stderr, /may or may not be recorded/);
  assert.equal(s.proofs().length, 1);
});

test('a failure that never reached a restarting Claudar is sent again', async (t) => {
  const m = machine();
  const restart = (body, server) => {
    const { port } = server.address();
    setImmediate(() => {
      server.close();
      server.closeAllConnections();
      setTimeout(() => server.listen(port, '127.0.0.1').unref(), 1000);
    });
    return { json: { run: 'sleep 0.3; exit 3', cwd: m.repo, planFolder: m.planFolder } };
  };
  const s = await stub(t, m, { answers: { '/flow/command': restart } });
  const answer = await run(['run', 'tests'], { ...s.env, CLAUDAR_GATE_RETRY_MS: '500' }, m.repo);
  assert.equal(answer.code, 1, answer.stderr);
  assert.deepEqual(s.proofs().map((p) => p.exitCode), [3]);
});

test('check reads only under the current folder or the temporary folder', async () => {
  const m = machine();
  const repository = fileURLToPath(new URL('..', import.meta.url));
  const env = envOf(m, 1);
  assert.equal((await run(['check', 'flows/default.json'], env, repository)).code, 0);
  const outside = join(repository, 'package.json');
  symlinkSync(outside, join(m.root, 'link'));
  for (const file of [outside, 'link']) {
    const answer = await run(['check', file], env, m.root);
    assert.equal(answer.code, 1, file);
    assert.match(answer.stderr, /current folder/);
    assert.doesNotMatch(answer.stderr, /private/);
  }
});

test('show lists the gates', async (t) => {
  const m = machine();
  const s = await stub(t, m);
  const answer = await run(['show'], s.env, m.root);
  assert.equal(answer.code, 0, answer.stderr);
  assert.equal(answer.stdout, 'tests  ready  command\n');
});

test('merge prints the merged URL and exits 0', async (t) => {
  const m = machine();
  const url = 'https://github.com/org/repo/pull/12';
  const s = await stub(t, m, { answers: { '/flow/merge': () => ({ json: { state: 'merged', url, sha: 'a'.repeat(40) } }) } });
  const answer = await run(['merge'], s.env, m.repo);
  assert.equal(answer.code, 0, answer.stderr);
  assert.match(answer.stdout, new RegExp(`merged: ${url}`));
  assert.deepEqual(s.posts.map((p) => [p.route, p.secret, p.body]), [['/flow/merge', 'sekret', { sessionId: 'abc' }]]);
});

test('merge prints the refusal as code: message and exits 1', async (t) => {
  const m = machine();
  const s = await stub(t, m, { answers: { '/flow/merge': () => ({ status: 400, json: { code: 'head_moved', message: 'push first' } }) } });
  const answer = await run(['merge'], s.env, m.repo);
  assert.equal(answer.code, 1);
  assert.equal(answer.stderr, 'head_moved: push first\n');
});

test('merge with no answer says the merge may have happened', async (t) => {
  const m = machine();
  const s = await stub(t, m, { answers: { '/flow/merge': () => null } });
  const answer = await run(['merge'], s.env, m.repo);
  assert.equal(answer.code, 2);
  assert.match(answer.stderr, /the merge may have happened, see claudar-gate show/);
});

test('merge takes no argument', async (t) => {
  const m = machine();
  const s = await stub(t, m);
  const answer = await run(['merge', 'now'], s.env, m.repo);
  assert.equal(answer.code, 1);
  assert.match(answer.stderr, /usage: claudar-gate/);
  assert.deepEqual(s.posts, []);
});

test('exit 2 when nothing listens, and nothing runs', async () => {
  const m = machine();
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  const file = join(m.root, 'verdict.txt');
  writeFileSync(file, 'ok');
  for (const args of [['run', 'tests'], ['pass', 'review', file], ['plan', m.planFolder], ['show'], ['merge']]) {
    const answer = await run(args, envOf(m, port), m.repo);
    assert.equal(answer.code, 2, args[0]);
    assert.match(answer.stderr, /not running/);
  }
});

test('check reads a partial flow file over the shipped one, offline and outside a session', async () => {
  const m = machine();
  const env = envOf(m, 1, { CLAUDE_CODE_SESSION_ID: '', XDG_STATE_HOME: join(m.root, 'none') });
  const put = (name, content) => {
    writeFileSync(join(m.root, name), typeof content === 'string' ? content : JSON.stringify(content));
    return name;
  };
  const good = await run(['check', put('good.json', { version: 1, gates: { tests: { by: 'command', run: 'node --test', in: 'build' } } })], env, m.root);
  assert.equal(good.code, 0, good.stderr);
  assert.match(good.stdout, /ok/);
  const refusals = [
    [put('unknown.json', { gates: { lint: { by: 'robot' } } }), /unknown\.json: gate "lint": by must be one of/],
    [put('broken.json', '{ secret'), /broken\.json: not valid JSON/],
    ['absent.json', /absent\.json: not found/],
    [join(m.root, 'state'), /not a file/],
  ];
  for (const [file, message] of refusals) {
    const answer = await run(['check', file], env, m.root);
    assert.equal(answer.code, 1, file);
    assert.match(answer.stderr, message);
    assert.doesNotMatch(answer.stderr, /secret/);
  }
});

// effective and ledger: a throwaway HOME, never the developer's config or Claudar.
function station(t) {
  const m = machine();
  const home = join(m.root, 'home');
  const config = join(home, '.config');
  mkdirSync(join(config, 'claudar', 'flows'), { recursive: true });
  const app = join(m.root, 'app');
  mkdirSync(join(app, '.claudar'), { recursive: true });
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: config, XDG_STATE_HOME: m.state, CLAUDAR_PROFILE: '', CLAUDE_CODE_SESSION_ID: '' };
  delete env.CLAUDE_CODE_SESSION_ID;
  delete env.CLAUDAR_PROFILE;
  const put = (path, content) => writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
  return { m, home, config: join(config, 'claudar'), app, env, put };
}

test('effective prints the shipped default, one gate per line, offline', async (t) => {
  const s = station(t);
  const answer = await run(['effective', s.app], { ...s.env, CLAUDAR_PORT: '1' }, s.m.root);
  assert.equal(answer.code, 0, answer.stderr);
  assert.match(answer.stdout, /^tests {2}command {2}- {2}blocking {2}-$/m);
  assert.match(answer.stdout, /^review {2}subagent {2}- {2}blocking {2}-$/m);
  assert.match(answer.stdout, /^no command: tests$/m);
  assert.match(answer.stdout, /^repo file: none$/m);
  assert.doesNotMatch(answer.stdout, /^removed:/m);
});

test('effective shows a gate a layer removed and a command that is set', async (t) => {
  const s = station(t);
  s.put(join(s.config, 'flow.json'), { gates: { review: null, e2e: { by: 'session', mission: 'check', per: 'work', needs: ['validate'] }, tests: { by: 'command', run: 'npm test', in: 'build', isBlocking: false } } });
  const answer = await run(['effective', s.app], s.env, s.m.root);
  assert.equal(answer.code, 0, answer.stderr);
  assert.match(answer.stdout, /^removed: review$/m);
  assert.match(answer.stdout, /^tests {2}command {2}npm test {2}non-blocking/m);
  assert.doesNotMatch(answer.stdout, /^no command:/m);
});

test('effective names a broken file and exits 1 without a stack', async (t) => {
  const s = station(t);
  s.put(join(s.app, '.claudar', 'flow.json'), '{ nope');
  const answer = await run(['effective', s.app], s.env, s.m.root);
  assert.equal(answer.code, 1);
  assert.match(answer.stderr, /flow\.json: not valid JSON/);
  assert.doesNotMatch(answer.stderr, /\n\s+at /);
  assert.equal(answer.stdout, '');
});

test('effective refuses a profile layer outside the flows folder', async (t) => {
  const s = station(t);
  s.put(join(s.config, 'profile.json'), { flows: { app: '../flow.json' } });
  const answer = await run(['effective', s.app], s.env, s.m.root);
  assert.equal(answer.code, 1);
  assert.match(answer.stderr, /must name a file in .*flows/);
});

test('effective says a repo file asking for auto merge is ignored, and whether it is approved', async (t) => {
  const s = station(t);
  const file = join(s.app, '.claudar', 'flow.json');
  s.put(file, { merge: 'auto' });
  let answer = await run(['effective', s.app], s.env, s.m.root);
  assert.equal(answer.code, 0, answer.stderr);
  assert.match(answer.stdout, /^merge: ask \(repo file asked for auto, ignored\)$/m);
  assert.match(answer.stdout, /^repo file: not approved$/m);
  const { createHash } = await import('node:crypto');
  mkdirSync(join(s.m.state, 'claudar'), { recursive: true });
  s.put(join(s.m.state, 'claudar', 'state.json'), { trustedFlows: { [file]: createHash('sha256').update(readFileSync(file)).digest('hex') } });
  answer = await run(['effective', s.app], s.env, s.m.root);
  assert.match(answer.stdout, /^repo file: approved$/m);
  assert.match(answer.stdout, /^merge: ask \(repo file asked for auto, ignored\)$/m);
});

const LEDGER = { works: [{
  id: 'fk3j2a1b2c3d', repo: 'claudar', request: 'add a thing', isDone: true, isStopped: false, startedAt: '2026-12-17T08:10:00.000Z',
  gates: [{ id: 'tests', lot: null, state: 'passed', failures: 1 }],
  log: [{ at: '2026-12-17T08:30:00.000Z', gate: 'tests', outcome: 'fail', text: 'code 1\u001b[2J\u001b]0;x\u0007 end\nnext' }],
  questions: [{ at: '2026-12-17T08:20:00.000Z', gate: 'build', text: '404 or redirect?\u001b[31m', answeredBy: null }],
}] };

test('ledger prints each work, its gates, log and questions as plain lines', async (t) => {
  const s = station(t);
  const server = await stub(t, s.m, { answers: { '/flow/ledger': () => ({ json: LEDGER }) } });
  const answer = await run(['ledger', 'claudar'], { ...s.env, CLAUDAR_PORT: String(server.port) }, s.m.root);
  assert.equal(answer.code, 0, answer.stderr);
  assert.deepEqual(server.posts.map((p) => [p.route, p.body.repo]), [['/flow/ledger', 'claudar']]);
  assert.match(answer.stdout, /fk3j2a1b2c3d {2}claudar {2}done {2}2026-12-17T08:10:00.000Z/);
  assert.match(answer.stdout, /add a thing/);
  assert.match(answer.stdout, /tests {2}passed {2}failures 1/);
  assert.match(answer.stdout, /fail {2}tests {2}code 1 end next$/m);
  assert.match(answer.stdout, /build {2}404 or redirect\? {2}open$/m);
  assert.doesNotMatch(answer.stdout, /[\u0000-\u0009\u000b-\u001f\u007f]/);
});

test('ledger prints a log entry without text with no undefined', async (t) => {
  const s = station(t);
  const body = { works: [{ ...LEDGER.works[0], log: [{ at: '2026-12-17T08:30:00.000Z', gate: 'tests', outcome: 'pass' }] }] };
  const server = await stub(t, s.m, { answers: { '/flow/ledger': () => ({ json: body }) } });
  const answer = await run(['ledger', 'claudar'], { ...s.env, CLAUDAR_PORT: String(server.port) }, s.m.root);
  assert.equal(answer.code, 0, answer.stderr);
  assert.doesNotMatch(answer.stdout, /undefined/);
  assert.match(answer.stdout, /pass {2}tests$/m);
});

test('ledger without a repo asks for all of them', async (t) => {
  const s = station(t);
  const server = await stub(t, s.m, { answers: { '/flow/ledger': () => ({ json: { works: [] } }) } });
  const answer = await run(['ledger'], { ...s.env, CLAUDAR_PORT: String(server.port) }, s.m.root);
  assert.equal(answer.code, 0, answer.stderr);
  assert.equal(server.posts[0].body.repo, null);
});

test('ledger exits 2 when Claudar is not running', async (t) => {
  const s = station(t);
  const closed = createServer();
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
  const { port } = closed.address();
  await new Promise((resolve) => closed.close(resolve));
  const answer = await run(['ledger', 'claudar'], { ...s.env, CLAUDAR_PORT: String(port) }, s.m.root);
  assert.equal(answer.code, 2);
  assert.match(answer.stderr, /not running/);
});

test('ledger refuses a repo with a slash or ..', async (t) => {
  const s = station(t);
  const server = await stub(t, s.m, { answers: { '/flow/ledger': () => ({ json: LEDGER }) } });
  for (const repo of ['a/b', '..', '../x', '.hidden']) {
    const answer = await run(['ledger', repo], { ...s.env, CLAUDAR_PORT: String(server.port) }, s.m.root);
    assert.equal(answer.code, 1, repo);
    assert.match(answer.stderr, /folder name/);
  }
  assert.equal(server.posts.length, 0);
});
