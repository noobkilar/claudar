import { readdirSync, readlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';

// Which Claude Code a session runs against the newest one installed: the binary of its pane's
// foreground claude process is named after its version (~/.local/share/claude/versions/<v>).
const VERSION = /^\d+(\.\d+)+$/;
const compare = (a, b) => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

export const newestVersion = (names) => names.filter((n) => VERSION.test(n)).sort(compare).at(-1) ?? null;

const versionsDir = () => join(homedir(), '.local', 'share', 'claude', 'versions');

export function createClaudeVersions({
  herdr,
  listVersions = () => { try { return readdirSync(versionsDir()); } catch { return []; } },
  readExe = (pid) => { try { return readlinkSync(`/proc/${pid}/exe`); } catch { return null; } },
} = {}) {
  return {
    async of(pane) {
      const newest = newestVersion(listVersions());
      const info = await herdr.request('pane.process_info', { pane_id: pane }).catch(() => null);
      const claude = (info?.process_info?.foreground_processes ?? []).find((p) => p.name === 'claude');
      const exe = claude ? readExe(claude.pid) : null;
      const running = exe && VERSION.test(basename(exe)) ? basename(exe) : null;
      return { running, newest, isOutdated: Boolean(running && newest && compare(running, newest) < 0) };
    },
  };
}
