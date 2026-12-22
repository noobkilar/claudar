// How far each spec or plan the day touched has got: spec-tracker's count when it is on PATH, the
// file's own Markdown checkboxes otherwise.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

const TASK = /^\s*[-*] \[( |x|X)\] /;

// undefined when spec-tracker is not installed, null when it has nothing for this doc.
function fromSpecTracker(doc, env) {
  try {
    const out = execFileSync('spec-tracker', ['json', doc], { cwd: existsSync(dirname(doc)) ? dirname(doc) : undefined, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return JSON.parse(out).tasks ?? null;
  } catch (e) {
    return e.code === 'ENOENT' ? undefined : null;
  }
}

function fromCheckboxes(doc) {
  let text;
  try {
    text = readFileSync(doc, 'utf8');
  } catch {
    return null;
  }
  const marks = text.split('\n').map((line) => TASK.exec(line)?.[1]).filter(Boolean);
  return marks.length ? { checked: marks.filter((m) => m !== ' ').length, total: marks.length } : null;
}

export function planProgress(docs, env = process.env) {
  const rows = [];
  for (const doc of new Set(docs)) {
    const tracked = fromSpecTracker(doc, env);
    const tasks = tracked === undefined ? fromCheckboxes(doc) : tracked;
    if (tasks) rows.push({ doc, checked: tasks.checked, total: tasks.total });
  }
  return rows;
}
