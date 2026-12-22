import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const TYPE = Object.fromEntries(Object.entries(EXT).map(([t, e]) => [e, t]));
export const IMAGE_NAME = /^[0-9a-f]{16}\.(png|jpg|webp|gif)$/;

// Images pasted into the page or into the terminal, named by content so each is written once.
export function createImageStore(dir) {
  return {
    save(buffer, type) {
      const ext = EXT[type];
      if (!ext) throw Object.assign(new Error(`unsupported image type ${type}`), { status: 400, code: 'image_type' });
      const name = `${createHash('sha256').update(buffer).digest('hex').slice(0, 16)}.${ext}`;
      const path = join(dir, name);
      if (!existsSync(path)) {
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        writeFileSync(path, buffer, { mode: 0o600 });
      }
      return { name, path };
    },
    read(name) {
      if (!IMAGE_NAME.test(name)) return null;
      const path = join(dir, name);
      return existsSync(path) ? { buffer: readFileSync(path), type: TYPE[name.split('.')[1]] } : null;
    },
  };
}

// Any other attached file keeps its own name, so Claude reads 'notes.pdf' and not a hash.
const safeName = (name) => String(name ?? '').split(/[\\/]/).pop().replace(/[\u0000-\u001f]/g, '').replace(/^\.+/, '').slice(0, 120) || 'fichier';

export function createFileStore(dir) {
  return {
    save(buffer, name) {
      const clean = safeName(name);
      const folder = join(dir, createHash('sha256').update(buffer).digest('hex').slice(0, 16));
      const path = join(folder, clean);
      if (!existsSync(path)) {
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        writeFileSync(path, buffer, { mode: 0o600 });
      }
      return { name: clean, path, size: buffer.length };
    },
  };
}
