import { execFile } from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { promisify } from 'node:util';

const run = promisify(execFile);
const TITLE = 'Choisir un dossier';
const PICK_TIMEOUT_MS = 10 * 60_000;
const PICKED_TTL_MS = 5 * 60_000;

// A service started by systemd has no display of its own: the desktop's sockets are where they always are.
function displayEnv(env, uid = process.getuid?.()) {
  const runtime = env.XDG_RUNTIME_DIR ?? (uid != null ? `/run/user/${uid}` : null);
  const hasWayland = runtime && existsSync(`${runtime}/wayland-0`);
  return {
    ...env,
    ...(runtime && !env.XDG_RUNTIME_DIR ? { XDG_RUNTIME_DIR: runtime } : {}),
    ...(!env.WAYLAND_DISPLAY && !env.DISPLAY && hasWayland ? { WAYLAND_DISPLAY: 'wayland-0' } : {}),
    ...(!env.DISPLAY && !env.WAYLAND_DISPLAY && !hasWayland ? { DISPLAY: ':0' } : {}),
  };
}

// The system's own folder dialog, per platform: no shell, fixed arguments, the start folder passed as data.
export const PICKERS = {
  linux: (start) => [
    ['zenity', ['--file-selection', '--directory', `--title=${TITLE}`, `--filename=${start}/`]],
    ['kdialog', ['--getexistingdirectory', start, '--title', TITLE]],
  ],
  darwin: (start) => [['osascript', ['-e', 'on run argv', '-e', 'POSIX path of (choose folder with prompt (item 1 of argv) default location (POSIX file (item 2 of argv)))', '-e', 'end run', TITLE, start]]],
  win32: () => [['powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command',
    'Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = $env:CLAUDAR_TITLE; $d.SelectedPath = $env:CLAUDAR_START; if ($d.ShowDialog() -eq "OK") { [Console]::Out.Write($d.SelectedPath) }']]],
};

// { path } when a folder was chosen, { isCancelled } when the dialog was closed, { isUnavailable } when no dialog can open.
export async function pickFolder({ start, platform = process.platform, exec = run, env = process.env } = {}) {
  const candidates = (PICKERS[platform] ?? (() => []))(start);
  const childEnv = { ...displayEnv(env), CLAUDAR_START: start, CLAUDAR_TITLE: TITLE };
  for (const [file, args] of candidates) {
    try {
      const { stdout } = await exec(file, args, { env: childEnv, timeout: PICK_TIMEOUT_MS });
      const path = String(stdout).trim().replace(/\/$/, '') || null;
      return path ? { path } : { isCancelled: true };
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      if (err.killed) return { isCancelled: true };
      if (typeof err.code === 'number' && !String(err.stderr ?? '').trim()) return { isCancelled: true };
      if (typeof err.code === 'number' && err.code === 1) return { isCancelled: true };
    }
  }
  return { isUnavailable: true };
}

// The folder the developer just chose in the system dialog: the one a space may bind to outside home, once.
export function createPickedFolders({ now = Date.now } = {}) {
  let picked = null;
  const real = (path) => { try { return realpathSync(path); } catch { return null; } };
  return {
    remember(path) {
      const folder = real(path);
      if (!folder || !statSync(folder).isDirectory()) return null;
      picked = { path: folder, at: now() };
      return folder;
    },
    // True once, within a few minutes, for exactly the folder that was picked.
    take(path) {
      const folder = real(path);
      const isPicked = Boolean(picked && folder && folder === picked.path && now() - picked.at < PICKED_TTL_MS);
      if (isPicked) picked = null;
      return isPicked;
    },
  };
}
