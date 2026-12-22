// Scans the files Claudar ships for the names its developer's profile lists.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Names of people and organisations never go in the repo: listing them here would publish them.
export function personalWords(file = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'claudar', 'leak-words')) {
  try {
    return readFileSync(file, 'utf8').split('\n').map(w => w.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

const escape = word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A line is a whole word, or a pattern between slashes.
function patternOf(line) {
  const source = line.startsWith('/') && line.endsWith('/') && line.length > 2 ? line.slice(1, -1) : null;
  return new RegExp(source ?? `(?<![\\p{L}\\p{N}_])${escape(line)}(?![\\p{L}\\p{N}_])`, 'giu');
}

export function findLeaks(paths, words = []) {
  const patterns = words.map(patternOf);
  const hits = [];
  for (const file of paths) {
    readFileSync(file, 'utf8').split('\n').forEach((text, index) => {
      for (const pattern of patterns) {
        for (const match of text.matchAll(pattern)) hits.push({ file, line: index + 1, word: match[0] });
      }
    });
  }
  return hits;
}
