import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const unit = (name) => readFileSync(new URL(`../systemd/${name}`, import.meta.url), 'utf8');

test('the runner starts, stops and restarts with Claudar, and has no start of its own', () => {
  assert.match(unit('claudar.service'), /^Wants=claudar-runner\.service$/m);
  assert.match(unit('claudar-runner.service'), /^PartOf=claudar\.service$/m);
  assert.doesNotMatch(unit('claudar-runner.service'), /\[Install\]/);
});

const script = new URL('../scripts/service-path.sh', import.meta.url).pathname;
const run = (code, env) => execFileSync('bash', ['-euo', 'pipefail', '-c', `. "${script}"; ${code}`], { env, encoding: 'utf8' });

function machine() {
  const root = mkdtempSync(join(tmpdir(), 'svc-'));
  const tool = (folder, name, body = 'exit 0') => {
    const dir = join(root, folder);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return dir;
  };
  return { root, home: join(root, 'home'), tool };
}

test('the services get the shell\'s folders that hold a tool they run, in its order', () => {
  const { home, tool } = machine();
  const nvm = tool('home/.nvm/versions/node/v24.1.0/bin', 'node');
  const herdr = tool('opt/herdr', 'herdr');
  const other = tool('opt/other', 'unrelated');
  const path = run('service_path', { HOME: home, PATH: `${herdr}:${other}:relative:${nvm}:/usr/bin:/bin` }).split(':');
  assert.deepEqual(path.slice(0, 3), [herdr, nvm, '/usr/bin']);
  assert.ok(path.includes(`${home}/.local/bin`), '~/.local/bin, even before anything is in it');
  assert.ok(!path.includes(other));
  assert.ok(!path.includes('relative'));
});

test('a Node reached through a shell-only folder is named where it lives, ahead of another one', () => {
  const { root, home, tool } = machine();
  const real = join(root, 'fnm/installation/bin');
  const shell = tool('run/fnm_multishells/123/bin', 'node', `printf %s "${real}"`);
  const older = tool('opt/older', 'node');
  const path = run('service_path', { HOME: home, PATH: `${shell}:${older}:/usr/bin:/bin` }).split(':');
  assert.equal(path[0], real);
  assert.ok(!path.includes(shell));
});

test('running it from the services\' own PATH gives the same one', () => {
  const { home, tool } = machine();
  const nvm = tool('home/.nvm/bin', 'node');
  const first = run('service_path', { HOME: home, PATH: `${nvm}:/usr/bin:/bin` });
  assert.equal(run('service_path', { HOME: home, PATH: first }), first);
});

test('the PATH written in a unit is escaped for systemd, and nothing else changes', () => {
  const { root } = machine();
  const source = new URL('../systemd/claudar.service', import.meta.url).pathname;
  run(`install_unit "${source}" "${root}" '/a b:/c%d:/e"f'`, { PATH: '/usr/bin:/bin' });
  const written = readFileSync(join(root, 'claudar.service'), 'utf8');
  assert.equal(written, unit('claudar.service').replace(/^Environment=PATH=.*$/m, () => 'Environment="PATH=/a b:/c%%d:/e\\"f"'));
});
