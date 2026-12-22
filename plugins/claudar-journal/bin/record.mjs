#!/usr/bin/env node
// The activity hook (UserPromptSubmit, Stop, PostToolUse): one line per event in the day file of the
// journal's activity directory. It never blocks Claude: every failure exits 0.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { activityDir, activityEntry } from '../src/record.mjs';

try {
  if (process.env.CLAUDAR_JOURNAL_RECORD !== 'off') {
    const entry = activityEntry(JSON.parse(readFileSync(0, 'utf8')));
    if (entry) {
      const dir = activityDir();
      mkdirSync(dir, { recursive: true });
      const now = new Date();
      const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      appendFileSync(join(dir, `${day}.jsonl`), `${JSON.stringify(entry)}\n`);
    }
  }
} catch {}
process.exit(0);
