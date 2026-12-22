import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Imported first by every test file that makes temporary folders: they all land in one, removed on exit.
const scratch = mkdtempSync(join(tmpdir(), 'claudar-test-'));
process.env.TMPDIR = scratch;
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
