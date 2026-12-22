import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
// As root, install.sh writes under /usr/share without the stubbed sudo.
const skip = process.getuid?.() === 0 && 'never run install.sh as root';

const REAL = ['awk', 'basename', 'bash', 'cat', 'chmod', 'cmp', 'cp', 'dirname', 'git', 'grep', 'head', 'id', 'install', 'ln', 'ls', 'mkdir', 'mktemp', 'mv', 'readlink', 'rm', 'rmdir', 'sed', 'tr', 'uname'];
const STUBS = ['apt-get', 'brew', 'claude', 'curl', 'gtk-update-icon-cache', 'herdr', 'jq', 'npm', 'parecord', 'playwright-cli', 'rtk', 'systemctl', 'update-desktop-database', 'zenity'];

function script(path, body) {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
}

function which(name) {
  return process.env.PATH.split(':').map((dir) => join(dir, name)).find((path) => existsSync(path));
}

function machine() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'uninstall-')));
  const [repo, home, stubs, share, tmp] = ['repo', 'home', 'stubs', 'share', 'tmp'].map((name) => join(root, name));
  const skipped = ['.git', 'node_modules', join('web', 'out')].map((name) => join(REPO, name));
  cpSync(REPO, repo, { recursive: true, filter: (from) => !skipped.includes(from) });
  for (const dir of [home, stubs, share, tmp]) mkdirSync(dir);
  for (const name of REAL) if (which(name)) symlinkSync(which(name), join(stubs, name));
  symlinkSync(process.execPath, join(stubs, 'node'));
  const calls = join(root, 'calls');
  writeFileSync(calls, '');
  for (const name of STUBS) script(join(stubs, name), `echo "${name} $*" >> "${calls}"`);
  // Runs the command only when it targets the fake system folder.
  script(join(stubs, 'sudo'), `echo "sudo $*" >> "${calls}"\n[ "$1" = -A ] && shift\nfor a; do last=$a; done\ncase "$last" in "${share}"/*) "$@" ;; *) exit 1 ;; esac`);
  const env = { HOME: home, PATH: stubs, TMPDIR: tmp, DISPLAY: '', WAYLAND_DISPLAY: '', GIT_CONFIG_NOSYSTEM: '1', CLAUDAR_SYSTEM_SHARE: share };
  const run = (file, args = [], from = repo) => {
    const result = spawnSync(join(stubs, 'bash'), [join(from, file), ...args], { env, encoding: 'utf8' });
    assert.equal(result.error, undefined);
    return { status: result.status, out: result.stdout + result.stderr };
  };
  const install = () => {
    const result = run('install.sh', ['--no-deps']);
    assert.equal(result.status, 0, result.out);
    return result.out;
  };
  const uninstall = () => {
    const result = run('uninstall.sh');
    assert.equal(result.status, 0, result.out);
    return result.out;
  };
  const put = (path, content) => {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), content);
  };
  const read = (path) => readFileSync(join(home, path), 'utf8');
  return { root, repo, home, share, stubs, calls, run, install, uninstall, put, read };
}

function snapshot(dir) {
  const entries = {};
  const walk = (folder) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      const stat = lstatSync(path);
      if (stat.isDirectory()) walk(path);
      else entries[relative(dir, path)] = stat.isSymbolicLink() ? `-> ${readlinkSync(path)}` : `${(stat.mode & 0o777).toString(8)} ${readFileSync(path, 'utf8')}`;
    }
  };
  walk(dir);
  return entries;
}

const UNITS = ['.config/systemd/user/claudar.service', '.config/systemd/user/claudar-runner.service'];
const LAUNCHER = '.local/share/applications/chrome-localhost__-Default.desktop';
const ICON = '.local/share/icons/hicolor/scalable/apps/claudar.svg';
const KEPT = ['.config/claudar/profile.json', '.config/claudar/welcome-pending', '.config/git/ignore', '.local/state/claudar/runner/runner.env', '.claude/settings.json'];

test('round trip: uninstall leaves only what is kept, a second install lands on the same files', { skip }, () => {
  const m = machine();
  m.install();
  const installed = snapshot(m.home);
  assert.ok(installed['.local/bin/claudar']);
  assert.ok(installed['.local/bin/claudar-gate']);
  m.uninstall();
  const left = Object.keys(snapshot(m.home)).filter((path) => !KEPT.includes(path));
  assert.deepEqual(left, []);
  assert.deepEqual(JSON.parse(m.read('.claude/settings.json')), {});
  assert.equal(existsSync(join(m.repo, 'web', 'out', 'index.html')), false);
  m.install();
  assert.deepEqual(snapshot(m.home), installed);
});

test('what the developer wrote comes back byte for byte', { skip }, () => {
  const m = machine();
  const statusline = '#!/usr/bin/env bash\ninput=$(cat)\necho mine\n';
  const settings = `${JSON.stringify({ model: 'opus', statusLine: { type: 'command', command: 'bash ~/.claude/statusline.sh' }, hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'mine.sh' }] }] } }, null, 2)}\n`;
  const mine = {
    '.claude/statusline.sh': statusline,
    '.claude/settings.json': settings,
    '.claude/rules/own.md': 'own rule\n',
    'my-rules/team.md': 'team rule\n',
    '.config/claudar/profile.json': '{ "profileRules": "~/my-rules" }\n',
    '.config/git/ignore': 'node_modules\n.claudar/\n',
    '.config/systemd/user/claudar.service.d/override.conf': '[Service]\n',
    '.local/bin/claudar-mine': 'own tool\n',
    '.local/share/applications/other.desktop': 'other\n',
    '.local/state/claudar/backlog.json': '[]\n',
  };
  for (const [path, content] of Object.entries(mine)) m.put(path, content);
  m.install();
  assert.match(m.read('.claude/statusline.sh'), /claudar-statusline-tap/);
  assert.ok(lstatSync(join(m.home, '.claude/rules/team.md')).isSymbolicLink());
  m.uninstall();
  for (const [path, content] of Object.entries(mine)) assert.equal(m.read(path), content, path);
  for (const gone of [...UNITS, LAUNCHER, ICON, '.claude/rules/team.md', '.local/bin/claudar']) assert.equal(existsSync(join(m.home, gone)), false, gone);
});

const WELCOME = '.config/claudar/welcome-pending';

test('a profile created from the example asks for the welcome, and only that one', { skip }, () => {
  const fresh = machine();
  fresh.install();
  assert.equal(existsSync(join(fresh.home, WELCOME)), true);

  const existing = machine();
  existing.put('.config/claudar/profile.json', '{}\n');
  existing.install();
  assert.equal(existsSync(join(existing.home, WELCOME)), false);

  const handedIn = machine();
  handedIn.put('team.json', '{}\n');
  const result = handedIn.run('install.sh', ['--no-deps', '--profile', join(handedIn.home, 'team.json')]);
  assert.equal(result.status, 0, result.out);
  assert.equal(existsSync(join(handedIn.home, WELCOME)), false);
});

test('the status line Claudar replaced on a click comes back, and a symlinked settings.json stays a link', { skip }, () => {
  const m = machine();
  const previous = { type: 'command', command: 'mine.sh' };
  m.put('dotfiles/settings.json', JSON.stringify({ statusLine: { type: 'command', command: '~/.local/bin/claudar-statusline' } }));
  m.put('.local/state/claudar/statusbar.json', JSON.stringify({ previous }));
  mkdirSync(join(m.home, '.claude'));
  symlinkSync(join(m.home, 'dotfiles/settings.json'), join(m.home, '.claude/settings.json'));
  m.uninstall();
  assert.ok(lstatSync(join(m.home, '.claude/settings.json')).isSymbolicLink());
  assert.deepEqual(JSON.parse(m.read('dotfiles/settings.json')), { statusLine: previous });
});

test('Claudar\'s own Playwright goes, with its browsers', { skip }, () => {
  const m = machine();
  m.put('.local/share/claudar/playwright/browsers/chromium-1/chrome', 'binary');
  m.uninstall();
  assert.equal(existsSync(join(m.home, '.local/share/claudar/playwright')), false);
});

test('the units are disabled, and old command names go with the new ones', { skip }, () => {
  const m = machine();
  mkdirSync(join(m.home, '.local/bin'), { recursive: true });
  for (const unit of UNITS) m.put(unit, 'unit\n');
  symlinkSync(join(m.home, '.local/bin/claudar-secret'), join(m.home, '.local/bin/cockpit-secret'));
  symlinkSync(join(m.repo, 'bin/claudar-secret'), join(m.home, '.local/bin/claudar-secret'));
  m.uninstall();
  const calls = readFileSync(m.calls, 'utf8');
  assert.match(calls, /systemctl --user disable --now claudar\.service/);
  assert.match(calls, /systemctl --user disable --now claudar-runner\.service/);
  assert.match(calls, /systemctl --user daemon-reload/);
  assert.deepEqual(readdirSync(join(m.home, '.local/bin')), []);
});

test('the WSL system launcher goes when it is this person\'s', { skip }, () => {
  const m = machine();
  const desktop = join(m.share, 'applications/claudar.desktop');
  const icon = join(m.share, 'icons/hicolor/scalable/apps/claudar.svg');
  for (const path of [desktop, icon]) mkdirSync(dirname(path), { recursive: true });
  writeFileSync(desktop, 'Exec=/home/someone-else/.local/bin/claudar open\n');
  writeFileSync(icon, readFileSync(join(m.repo, 'icon.svg')));
  m.uninstall();
  assert.ok(existsSync(desktop) && existsSync(icon));
  writeFileSync(desktop, `Exec=${m.home}/.local/bin/claudar open\n`);
  m.uninstall();
  assert.equal(existsSync(desktop) || existsSync(icon), false);
});

test('run from another checkout than the installed one, nothing is removed', { skip }, () => {
  const m = machine();
  m.install();
  const other = join(m.root, 'other');
  cpSync(m.repo, other, { recursive: true });
  const before = snapshot(m.home);
  writeFileSync(m.calls, '');
  const result = m.run('uninstall.sh', [], other);
  assert.equal(result.status, 1, result.out);
  assert.ok(result.out.includes(join(m.repo, 'uninstall.sh')), result.out);
  assert.deepEqual(snapshot(m.home), before);
  assert.equal(readFileSync(m.calls, 'utf8'), '');
});

test('an unknown argument removes nothing, and nothing to remove is one line', { skip }, () => {
  const m = machine();
  m.install();
  const before = snapshot(m.home);
  assert.equal(m.run('uninstall.sh', ['--help']).status, 2);
  assert.deepEqual(snapshot(m.home), before);
  m.uninstall();
  assert.equal(m.uninstall().trim().split('\n').length, 1);
});
