import { realpathSync, readFileSync, statSync } from 'node:fs';
import { basename, extname } from 'node:path';

// A file Claude read, for the conversation's thumbnails. Only under the given roots, after
// resolving symlinks, and never anything that looks like a credential.
const MAX_BYTES = 20 * 1024 * 1024;
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const SECRET = /(^|\/)\.(ssh|gnupg|aws|docker)\/|(^|\/)\.git\/|\.(env|pem|key|p12|pfx|keystore)$|(^|\/)\.env(\.|$)|token|secret|credential|password|id_(rsa|ed25519|ecdsa)/i;

export function readLocal(path, { roots }) {
  let real;
  try { real = realpathSync(String(path ?? '')); } catch { return { refused: 'missing' }; }
  if (SECRET.test(real) || SECRET.test(String(path))) return { refused: 'secret' };
  const allowed = roots.flatMap((r) => { try { return [realpathSync(r)]; } catch { return []; } });
  if (!allowed.some((r) => real === r || real.startsWith(`${r}/`))) return { refused: 'outside' };
  const stat = statSync(real);
  if (!stat.isFile()) return { refused: 'missing' };
  if (stat.size > MAX_BYTES) return { refused: 'too_large' };
  const type = IMAGE_TYPES[extname(real).toLowerCase()];
  if (type) return { buffer: readFileSync(real), type };
  const buffer = readFileSync(real);
  if (buffer.subarray(0, 8000).includes(0)) return { refused: 'binary' };
  return { text: buffer.toString('utf8').slice(0, 400_000), name: basename(real) };
}
