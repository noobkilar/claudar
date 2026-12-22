import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
const COMMAND = /<command-name>\/?([^<]+)<\/command-name>/;

export function skillUsesOf(line) {
  if (!line || line.isSidechain) return [];
  const at = line.timestamp;
  const content = line.message?.content;
  if (line.type === 'assistant' && Array.isArray(content)) {
    return content.filter((c) => c?.type === 'tool_use' && c.name === 'Skill' && c.input?.skill).map((c) => ({ at, name: c.input.skill, via: 'skill', ...(line.cwd ? { cwd: line.cwd } : {}) }));
  }
  if (line.type === 'user') {
    const texts = typeof content === 'string' ? [content] : (Array.isArray(content) ? content : []).filter((c) => c?.type === 'text').map((c) => c.text);
    return texts.flatMap((t) => {
      const m = COMMAND.exec(t);
      return m ? [{ at, name: m[1].trim(), via: 'command', ...(line.cwd ? { cwd: line.cwd } : {}) }] : [];
    });
  }
  return [];
}

// Where a skill is defined, looked up the way Claude Code does: the repo it ran in (or a parent), then ~/.claude.
export function skillHome(name, cwd, home = homedir()) {
  const plugin = /^([^:]+):/.exec(name);
  if (plugin) return { kind: 'plugin', label: `Plugin ${plugin[1]}` };
  for (let dir = cwd; dir && dir !== dirname(dir) && dir !== home; dir = dirname(dir)) {
    if (existsSync(join(dir, '.claude', 'skills', name)) || existsSync(join(dir, '.claude', 'commands', `${name}.md`))) return { kind: 'repo', label: basename(dir) };
  }
  if (existsSync(join(home, '.claude', 'skills', name)) || existsSync(join(home, '.claude', 'commands', `${name}.md`))) return { kind: 'global', label: 'Global' };
  return { kind: 'builtin', label: 'Claude Code' };
}
