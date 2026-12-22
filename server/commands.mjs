import { openSync, readSync, closeSync, statSync } from 'node:fs';

// Slash commands Claude Code runs itself; the skills come from the session's own transcript.
export const BUILT_IN = [
  ['clear', 'Vide la conversation et repart à neuf'],
  ['compact', 'Résume la conversation pour libérer du contexte (instructions possibles après)'],
  ['context', 'Montre ce qui remplit le contexte'],
  ['cost', 'Coût et durée de la session'],
  ['model', 'Change de modèle'],
  ['effort', "Change l'effort de réflexion"],
  ['rename', 'Donne un nom à la session'],
  ['resume', 'Reprend une autre session'],
  ['remote-control', 'Allume ou coupe Remote Control'],
  ['memory', 'Ouvre les fichiers de mémoire'],
  ['agents', 'Gère les sous-agents'],
  ['mcp', 'État des serveurs MCP'],
  ['hooks', 'Hooks configurés'],
  ['permissions', 'Règles de permission'],
  ['config', 'Réglages de Claude Code'],
  ['status', 'Version, modèle, compte'],
  ['usage', 'Limites du forfait'],
  ['review', 'Revue de code de la branche'],
  ['init', 'Écrit un CLAUDE.md pour ce repo'],
  ['help', 'Aide de Claude Code'],
].map(([name, description]) => ({ name, description, kind: 'built-in' }));

const SKILL_LINE = /^- ([\w.:-]+): (.*)$/;
const CHUNK = 1 << 20;
// Per transcript, how far it was read and the skills known at that point: a transcript only grows.
const cache = new Map();

function readFrom(path, offset, size) {
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(Math.min(CHUNK, size - offset));
    const parts = [];
    for (let at = offset; at < size; at += buffer.length) {
      const n = readSync(fd, buffer, 0, Math.min(buffer.length, size - at), at);
      parts.push(Buffer.from(buffer.subarray(0, n)));
    }
    return Buffer.concat(parts).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

export function commandsOf(path) {
  let size = 0;
  try { size = statSync(path).size; } catch { return BUILT_IN; }
  const hit = cache.get(path) ?? { offset: 0, skills: new Map() };
  if (size > hit.offset) {
    const text = readFrom(path, hit.offset, size);
    const end = text.lastIndexOf('\n') + 1;
    for (const line of text.slice(0, end).split('\n')) {
      if (!line.includes('"skill_listing"')) continue;
      let attachment;
      try { attachment = JSON.parse(line).attachment; } catch { continue; }
      if (attachment?.type !== 'skill_listing') continue;
      if (attachment.isInitial) hit.skills = new Map();
      const described = new Map();
      for (const l of String(attachment.content ?? '').split('\n')) {
        const m = SKILL_LINE.exec(l);
        if (m) described.set(m[1], m[2].trim());
      }
      // The names array is the listing itself; a skill may come with no description line.
      for (const name of Array.isArray(attachment.names) ? attachment.names : [...described.keys()]) hit.skills.set(name, described.get(name) ?? hit.skills.get(name) ?? '');
    }
    hit.offset += Buffer.byteLength(text.slice(0, end));
    cache.set(path, hit);
  }
  const skills = [...hit.skills].map(([name, description]) => ({ name, description, kind: 'skill' }));
  const names = new Set(skills.map((s) => s.name));
  return [...BUILT_IN.filter((b) => !names.has(b.name)), ...skills];
}
