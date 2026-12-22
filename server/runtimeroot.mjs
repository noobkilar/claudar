import { lstatSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// Without XDG_RUNTIME_DIR the files (they carry the MCP secret) go in a directory only this user can use.
export function runtimeRoot(env = process.env, uid = process.getuid(), base = tmpdir()) {
  if (env.XDG_RUNTIME_DIR) return env.XDG_RUNTIME_DIR;
  const dir = join(base, `claudar-runtime-${uid}`);
  mkdirSync(dir, { mode: 0o700, recursive: true });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & 0o077) !== 0) {
    throw new Error(`${dir} is not a private directory owned by uid ${uid}; set XDG_RUNTIME_DIR or remove it`);
  }
  return dir;
}
