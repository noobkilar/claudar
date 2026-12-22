import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { touchesOverlap } from './flowlots.mjs';

const FRONTMATTER = /^---\n([\s\S]*?)\n---(?:\n|$)/;
const unquote = (text) => text.trim().replace(/^(["'])(.*)\1$/, '$2');

function pathsOf(content) {
  const block = FRONTMATTER.exec(content)?.[1];
  if (block === undefined) return [];
  const lines = block.split('\n');
  const start = lines.findIndex((line) => /^paths:/.test(line));
  if (start === -1) return [];
  const inline = /^paths:\s*\[(.*)\]\s*$/.exec(lines[start]);
  if (inline) return inline[1].split(',').map(unquote).filter(Boolean);
  const paths = [];
  for (const line of lines.slice(start + 1)) {
    const item = /^\s+-\s+(.+)$/.exec(line);
    if (!item) break;
    paths.push(unquote(item[1]));
  }
  return paths;
}

export function ruleFilesFor(repoDir, touches) {
  const folder = join(repoDir, '.claude', 'rules');
  let names;
  try {
    names = readdirSync(folder).filter((name) => name.endsWith('.md')).sort();
  } catch {
    return [];
  }
  return names.map((name) => join(folder, name)).filter((path) => {
    try {
      const paths = pathsOf(readFileSync(path, 'utf8'));
      return paths.length > 0 && touchesOverlap(paths, touches);
    } catch {
      return false;
    }
  });
}
