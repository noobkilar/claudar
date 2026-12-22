import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { profile } from './profile.mjs';

const run = promisify(execFile);

const COSMIC = {
  command: 'cosmic-screenshot --interactive=false --modal=false --notify=false -s {dir}',
  regionCommand: 'cosmic-screenshot --interactive=true --modal=true --notify=false -s {dir}',
};

// The whole desktop, every monitor, taken by the desktop itself: no picker, nothing leaves the PC.
// With isRegion, the tool's own selector opens and the developer draws the zone; cancelling writes nothing.
// The command is split on spaces, with no shell. When it fails, the page falls back to the browser's screen picker.
export async function desktopScreenshot({ exec = run, isRegion = false, commands = profile().screenshot } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'claudar-shot-'));
  try {
    const key = isRegion ? 'regionCommand' : 'command';
    const [bin, ...args] = (commands?.[key] || COSMIC[key]).trim().split(/\s+/).map((part) => part.replaceAll('{dir}', dir));
    await exec(bin, args, { timeout: isRegion ? 180_000 : 10_000 });
    const file = readdirSync(dir).find((f) => f.endsWith('.png'));
    if (!file) throw Object.assign(new Error('no screenshot written'), { code: 'no_screenshot' });
    return readFileSync(join(dir, file));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
