import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const HARNESS = `set -euo pipefail
green() { echo "ok $1"; }
warn() { echo "warn $1"; }
need() { if command -v "$1" >/dev/null 2>&1; then green "$1 present"; elif "$3"; then green "$1 installed"; else warn "$1 missing"; fi; }
. "$CLAUDAR/scripts/optional-tools.sh"
setup_optional_tools`;

// What the stubs of npm and of the CLI it installs leave on disk.
const EFFECTS = {
  npm: `case "$1" in
  install) pkg="$4/lib/node_modules/@playwright/cli"; mkdir -p "$4/bin" "$pkg"; printf '{"name": "@playwright/cli", "version": "%s"}' "\${5##*@}" >"$pkg/package.json"; cp "$STUB_CLI" "$4/bin/playwright-cli" ;;
  uninstall) rm -rf "$4/lib/node_modules/@playwright/cli" "$4/bin/playwright-cli" ;;
esac`,
  'playwright-cli': `case "$*" in
  "install --skills --global") mkdir -p "$HOME/.claude/skills/playwright-cli"; echo "the skill" >"$HOME/.claude/skills/playwright-cli/SKILL.md" ;;
  *" open "*) echo "opened in $PWD browsers $PLAYWRIGHT_BROWSERS_PATH config $PLAYWRIGHT_MCP_CONFIG" >>"$LOG" ;;
esac`,
};

const OLD_CONFIG = '{"browser":{"browserName":"chromium","launchOptions":{"channel":"chromium"}}}\n';
const OLD_PACKAGE = 'lib/node_modules/@playwright/cli';
// What an earlier install left for every session on the machine.
const oldInstall = () => ({
  '.claude/skills/playwright-cli/SKILL.md': 'the skill\n',
  '.playwright/cli.config.json': OLD_CONFIG,
  [`${OLD_PACKAGE}/package.json`]: '{"name": "@playwright/cli", "version": "0.1.20"}',
  [`${OLD_PACKAGE}/node_modules/playwright-core/browsers.json`]: '{"browsers":[{"name":"chromium","revision":"1111"},{"name":"firefox","revision":"2"}]}',
  '.cache/ms-playwright/chromium-1111/chrome': 'binary',
});

// Each tool is a stub that logs its arguments and fails when its command line starts with a `failing` entry.
function run({ settings, missing = [], failing = [], says = {}, dirs = [], files = {}, env = {}, withDeps = 1 } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'tools-'));
  const bin = join(home, 'bin');
  const log = join(home, 'log');
  mkdirSync(bin);
  mkdirSync(join(home, '.claude'));
  writeFileSync(log, '');
  for (const dir of dirs) mkdirSync(join(home, dir), { recursive: true });
  if (settings) writeFileSync(join(home, '.claude', 'settings.json'), settings);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), text, { mode: path.includes('bin/') ? 0o755 : 0o644 });
  }
  const stub = (path, name) => {
    const refusals = failing.filter((f) => f.split(' ')[0] === name).map((f) => `case "${name} $*" in "${f}"*) exit 1;; esac`);
    writeFileSync(path, ['#!/bin/sh', `echo "${name} $*" >> "${log}"`, name === 'rtk' ? `[ "$1" = init ] && echo "CLAUDE_CONFIG_DIR=$CLAUDE_CONFIG_DIR" >> "${log}"` : '', ...refusals, EFFECTS[name] ?? '', says[name] ? `echo "${says[name]}"` : '', `read -r line && echo "${name} read stdin" >> "${log}"`, 'exit 0'].join('\n'));
    chmodSync(path, 0o755);
  };
  for (const name of ['rtk', 'npm', 'curl', 'sfw'].filter((n) => !missing.includes(n) && (n !== 'sfw' || env.SFW))) stub(join(bin, name), name);
  const stubCli = join(home, 'stub-playwright-cli');
  stub(stubCli, 'playwright-cli');
  symlinkSync(process.execPath, join(bin, 'node'));
  const r = spawnSync('bash', ['-c', HARNESS], { encoding: 'utf8', input: 'typed by the person\n'.repeat(20), env: { HOME: home, BIN: bin, PATH: `${bin}:/usr/bin:/bin`, CLAUDAR: REPO, STUB_CLI: stubCli, LOG: log, with_deps: String(withDeps), ...env } });
  return { home, bin, status: r.status, out: r.stdout + r.stderr, log: existsSync(log) ? readFileSync(log, 'utf8') : '' };
}

const playwrightDir = (home) => join(home, '.local', 'share', 'claudar', 'playwright');

test('rtk without a hook is initialised with the non-interactive flags', () => {
  assert.match(run().log, /^rtk init -g --hook-only --auto-patch --no-trust-filters$/m);
});

test('a hook already in settings.json is not installed twice', () => {
  const settings = '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"rtk hook claude"}]}]}}';
  assert.doesNotMatch(run({ settings }).log, /^rtk init/m);
});

test('a hook wrapped by the developer in a script of their own counts as present', () => {
  const settings = '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"sh /home/a/.claude/hooks/rtk-outside-auto.sh"}]}]}}';
  assert.doesNotMatch(run({ settings }).log, /^rtk init/m);
});

test('another program named rtk is left alone', () => {
  const r = run({ failing: ['rtk gain'] });
  assert.doesNotMatch(r.log, /^rtk init/m);
  assert.match(r.out, /warn .*rtk/);
});

test('CLAUDE_HOME is where rtk writes', () => {
  assert.match(run({ env: { CLAUDE_HOME: '/x/claude' } }).log, /^CLAUDE_CONFIG_DIR=\/x\/claude$/m);
});

test('Claudar gets its own pinned CLI, in its own folder, and nothing for the other sessions', () => {
  const { home, bin, log, out } = run();
  assert.ok(log.split('\n').includes(`npm install -g --prefix ${playwrightDir(home)}/npm @playwright/cli@0.1.26`), log + out);
  assert.equal(readFileSync(join(playwrightDir(home), 'skills-home/.claude/skills/playwright-cli/SKILL.md'), 'utf8'), 'the skill\n');
  assert.equal(JSON.parse(readFileSync(join(playwrightDir(home), 'cli.config.json'), 'utf8')).browser.launchOptions.channel, 'chromium');
  for (const path of ['.claude/skills/playwright-cli', '.playwright']) assert.equal(existsSync(join(home, path)), false, path);
  assert.equal(existsSync(join(bin, 'playwright-cli')), false);
});

test('its browser is downloaded and started apart from any other on the machine', () => {
  const { home, log } = run();
  assert.match(log, /^playwright-cli install-browser chromium$/m);
  const opened = /^opened in (.*) browsers (.*) config (.*)$/m.exec(log);
  assert.deepEqual(opened.slice(2), [join(playwrightDir(home), 'browsers'), join(playwrightDir(home), 'cli.config.json')]);
  assert.notEqual(opened[1], process.cwd());
  assert.equal(existsSync(opened[1]), false);
  assert.match(log, /^playwright-cli -s=claudar-check close$/m);
});

test('the version already there is not installed again', () => {
  const files = { '.local/share/claudar/playwright/npm/lib/node_modules/@playwright/cli/package.json': '{"name": "@playwright/cli", "version": "0.1.26"}', '.local/share/claudar/playwright/npm/bin/playwright-cli': '#!/bin/sh\n' };
  const home = run({ files });
  assert.doesNotMatch(home.log, /^npm install/m);
});

test('a playwright-cli found on PATH is someone else\'s: not used, not removed', () => {
  const { bin, log } = run({ files: { 'bin/playwright-cli': '#!/bin/sh\necho theirs\n' } });
  assert.match(log, /^npm install /m);
  assert.doesNotMatch(log, /^npm uninstall/m);
  assert.equal(readFileSync(join(bin, 'playwright-cli'), 'utf8'), '#!/bin/sh\necho theirs\n');
});

test('npm goes through the supply-chain firewall a machine has', () => {
  assert.match(run({ env: { SFW: '1' } }).log, /^sfw npm install /m);
});

test('a refused npm install warns, names the command and leaves the old install', () => {
  const r = run({ failing: ['npm install'], files: oldInstall() });
  assert.equal(r.status, 0);
  assert.match(r.out, /warn .*npm install -g --prefix \S+\/playwright\/npm @playwright\/cli@0\.1\.26/);
  assert.equal(existsSync(join(r.home, '.claude/skills/playwright-cli')), true);
});

test('a browser that does not download or start is reported, and the old install stays', () => {
  for (const failing of ['playwright-cli install-browser', 'playwright-cli -s=claudar-check open']) {
    const r = run({ failing: [failing], files: oldInstall() });
    assert.equal(r.status, 0);
    assert.match(r.out, /warn .*Chromium/, failing);
    assert.equal(existsSync(join(r.home, OLD_PACKAGE)), true);
  }
});

test('--no-deps installs and configures nothing', () => {
  const r = run({ withDeps: 0 });
  assert.equal(r.status, 0);
  assert.equal(r.log, '');
});

test('no tool can read what the person types', () => {
  assert.doesNotMatch(run().log, /read stdin/);
});

test('what an earlier install put on the machine goes, the shared browsers stay', () => {
  const r = run({ files: oldInstall() });
  for (const path of ['.claude/skills/playwright-cli', '.playwright', OLD_PACKAGE]) assert.equal(existsSync(join(r.home, path)), false, path + r.out);
  assert.equal(existsSync(join(r.home, '.cache/ms-playwright/chromium-1111/chrome')), true);
  assert.match(r.out, /rm -rf \S+\/chromium-1111/);
});

test('a skill, a config or a package someone else relies on is left', () => {
  const files = {
    ...oldInstall(),
    '.claude/skills/playwright-cli/SKILL.md': 'edited by them\n',
    '.playwright/cli.config.json': '{"mine":true}',
    'lib/node_modules/their-tool/package.json': '{"name": "their-tool", "dependencies": {"@playwright/cli": "*"}}',
  };
  const r = run({ files });
  for (const [path, text] of Object.entries(files)) assert.equal(readFileSync(join(r.home, path), 'utf8'), text, path);
  assert.match(r.out, /warn .*skills\/playwright-cli/);
});

test('rtk is told to leave vitest output whole', () => {
  const { home } = run({ says: { rtk: 'Config: $HOME/.config/rtk/config.toml' } });
  assert.match(readFileSync(join(home, '.config/rtk/config.toml'), 'utf8'), /^\[hooks\]\nexclude_commands = \["vitest"\]$/m);
});

test('an rtk config the person already has is kept', () => {
  const { home } = run({ says: { rtk: 'Config: $HOME/.config/rtk/config.toml' }, files: { '.config/rtk/config.toml': '# mine\n' } });
  assert.equal(readFileSync(join(home, '.config/rtk/config.toml'), 'utf8'), '# mine\n');
});
