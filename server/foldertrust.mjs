import { execFile } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import { hiddenEnv } from './hiddenclaude.mjs';
import { parseTrustDialog } from './trustdialog.mjs';
import { screenStateOf } from './voicescreen.mjs';

const POLL_MS = 400;
const IS_YES_PICKED = /^\s*❯ Yes, I trust this (?:folder|repository)\s*$/m;
const TIMEOUT_MS = 20_000;
// Wide enough that Claude Code never breaks a path over two lines.
const COLUMNS = '500';

// Has Claude Code trust a folder the developer chose: a hidden `claude` asks, the answer is typed only
// when the question names that very folder, and nothing else is ever sent to it.
export function createFolderTrust({ socket, exec = promisify(execFile), home = homedir(), now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const pending = new Map();
  let last = Promise.resolve();

  async function answer(dir) {
    const tmux = async (...args) => (await exec('tmux', ['-S', socket, '-f', '/dev/null', ...args], { env: hiddenEnv(), cwd: dir, timeout: 10_000 })).stdout;
    const kill = () => tmux('kill-server').catch(() => {});
    mkdirSync(dirname(socket), { recursive: true, mode: 0o700 });
    await kill();
    try {
      await tmux('new-session', '-d', '-s', 'trust', '-x', COLUMNS, '-y', '60', '-c', dir, 'claude',
        '--setting-sources', 'user', '--strict-mcp-config', '--model', 'haiku', '--settings', JSON.stringify({ disableAllHooks: true }));
      let isFolderChecked = false;
      for (const until = now() + TIMEOUT_MS; now() < until; await sleep(POLL_MS)) {
        const screen = await tmux('capture-pane', '-p', '-t', 'trust');
        const state = screenStateOf(screen);
        if (state === 'ready') return true;
        // The dialog drops the keys typed as it appears: each one is sent again until the screen shows it.
        if (isFolderChecked && IS_YES_PICKED.test(screen)) {
          await tmux('send-keys', '-t', 'trust', 'Enter');
          continue;
        }
        const dialog = parseTrustDialog(screen);
        if (!dialog) continue;
        if (dialog.path !== dir) return false;
        isFolderChecked = true;
        await tmux('send-keys', '-t', 'trust', dialog.yesKey);
      }
      return false;
    } finally {
      await kill();
    }
  }

  return {
    // Resolves to whether Claude Code now trusts `dir`, never rejects.
    trust(dir) {
      // Claude Code trusts the home folder for one session only.
      if (dir === home) return Promise.resolve(false);
      const run = last.then(() => answer(dir)).catch(() => false);
      last = run;
      pending.set(dir, run);
      return run.finally(() => { if (pending.get(dir) === run) pending.delete(dir); });
    },
    settled: async (dir) => { await pending.get(dir); },
  };
}
