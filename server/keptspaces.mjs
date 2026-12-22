import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';

const LABEL_MAX = 80;
export const isKeptId = (id) => /^sp_[0-9a-f]{8}$/.test(String(id ?? ''));

function directoryAt(path) {
  try { const real = realpathSync(resolve(String(path ?? ''))); return statSync(real).isDirectory() ? real : null; } catch { return null; }
}

// A folder the developer may bind a space to: a directory inside the home folder.
export function homeDirectory(path, home = homedir()) {
  const absolute = resolve(String(path ?? ''));
  let real;
  try { real = realpathSync(absolute); } catch { return null; }
  const root = realpathSync(home);
  if (real !== root && !real.startsWith(root + sep)) return null;
  try { return statSync(real).isDirectory() ? real : null; } catch { return null; }
}

// Spaces the developer made, kept over herdr: herdr closes a workspace when its last session leaves,
// so the name, the folder and the link to the live workspace live here, and the workspace is made
// again when something is started in the space.
export const ROOT_ID = 'root';

// `rootLabel` and `rootDir`: the default space, always in the menu, where a session with no space opens.
export function createKeptSpaces({ state, persist, herdr, home = homedir(), rootLabel = () => 'root', rootDir = () => home }) {
  const all = () => (Array.isArray(state.spaces) ? state.spaces : (state.spaces = []));
  const find = (id) => all().find((s) => s.id === id) ?? null;
  const byWorkspace = (workspaceId) => all().find((s) => s.workspaceId === workspaceId) ?? null;
  const labelOf = (value) => String(value ?? '').trim().slice(0, LABEL_MAX);

  return {
    all,
    find,
    byWorkspace,
    // The space a menu id names, whether it is a kept id or the herdr workspace a kept space is on.
    resolve: (id) => (isKeptId(id) ? find(id) : byWorkspace(id)),
    // `isPicked`: the folder came from the system dialog, so it may sit outside the home folder.
    create({ label, dir, isPicked = false }) {
      const name = labelOf(label);
      const folder = homeDirectory(dir, home) ?? (isPicked ? directoryAt(dir) : null);
      if (!name || !folder) return null;
      const space = { id: `sp_${randomBytes(4).toString('hex')}`, label: name, dir: folder, workspaceId: null };
      all().push(space);
      persist(state);
      return space;
    },
    rename(id, label) {
      const space = find(id);
      const name = labelOf(label);
      if (!space || !name) return null;
      space.label = name;
      persist(state);
      return space;
    },
    remove(id) {
      const at = all().findIndex((s) => s.id === id);
      if (at < 0) return null;
      const [gone] = all().splice(at, 1);
      persist(state);
      return gone;
    },
    // Menu spaces: every live herdr workspace, a kept one under its own label and folder, then the
    // kept spaces with no workspace at the moment.
    merge(live = []) {
      const linked = new Set();
      const spaces = live.map((w) => {
        const kept = byWorkspace(w.id);
        if (!kept || kept.label.toLowerCase() !== String(w.label ?? '').toLowerCase()) return { ...w, isKept: false };
        linked.add(kept.id);
        return { ...w, label: kept.label, dir: kept.dir, keptId: kept.id, isKept: true };
      });
      const missing = all().filter((s) => !linked.has(s.id)).map((s, i) => ({ id: s.id, label: s.label, dir: s.dir, keptId: s.id, isKept: true, number: 10_000 + i, paneCount: 0 }));
      const hasRoot = [...spaces, ...missing].some((s) => String(s.label ?? '').toLowerCase() === rootLabel().toLowerCase());
      const root = hasRoot ? [] : [{ id: ROOT_ID, label: rootLabel(), dir: rootDir(), isKept: true, isRoot: true, number: -1, paneCount: 0 }];
      return [...root, ...spaces, ...missing];
    },
    // Where a session started in a menu space opens: its herdr workspace and, for a kept space, its folder.
    async startTarget(id) {
      if (id === ROOT_ID) return this.rootTarget();
      const kept = isKeptId(id) ? find(id) : byWorkspace(id);
      if (isKeptId(id) && !kept) return null;
      if (kept) { const workspaceId = await this.workspaceOf(kept); return workspaceId ? { workspaceId, dir: kept.dir } : null; }
      return { workspaceId: id, dir: null };
    },
    // The default space: the herdr workspace carrying its name, made in the projects folder when there is none.
    async rootTarget() {
      const label = rootLabel();
      const live = (await herdr.snapshot()).workspaces.find((w) => String(w.label ?? '').toLowerCase() === label.toLowerCase());
      const workspaceId = live?.workspace_id ?? (await herdr.createWorkspace({ cwd: rootDir(), label }))?.workspace_id ?? null;
      return workspaceId ? { workspaceId, dir: rootDir() } : null;
    },
    // The herdr workspace of a space, made when it has none or when herdr closed it.
    async workspaceOf(space) {
      const snapshot = await herdr.snapshot();
      const alive = snapshot.workspaces.find((w) => w.workspace_id === space.workspaceId && String(w.label ?? '').toLowerCase() === space.label.toLowerCase());
      if (alive) return alive.workspace_id;
      if (!existsSync(space.dir)) return null;
      const made = await herdr.createWorkspace({ cwd: space.dir, label: space.label });
      space.workspaceId = made?.workspace_id ?? null;
      persist(state);
      return space.workspaceId;
    },
  };
}
