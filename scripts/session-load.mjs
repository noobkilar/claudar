// node scripts/session-load.mjs <sessionId>...: the context each session and its subagents sent.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Tail, subagentsOf, transcriptPath } from '../server/transcripts.mjs';

export function loadOf(lines) {
  // One request is written as several records, each with the request's whole usage.
  const usages = new Map();
  for (const { type, message } of lines) {
    if (type !== 'assistant' || !message?.usage || message.model === '<synthetic>') continue;
    usages.set(message.id, message.usage);
  }
  const load = { startupTokens: 0, requests: usages.size, sentTokens: 0, cacheWriteTokens: 0, outputTokens: 0 };
  let isFirst = true;
  for (const u of usages.values()) {
    const sent = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    if (isFirst) load.startupTokens = sent;
    isFirst = false;
    load.sentTokens += sent;
    load.cacheWriteTokens += u.cache_creation_input_tokens ?? 0;
    load.outputTokens += u.output_tokens ?? 0;
  }
  return load;
}

const row = (label, load) => `${label} requests=${load.requests} startup=${load.startupTokens} `
  + `sent=${load.sentTokens} cacheWrite=${load.cacheWriteTokens} output=${load.outputTokens}`;

function main(sessionIds) {
  if (!sessionIds.length) {
    console.error('usage: node scripts/session-load.mjs <sessionId>...');
    return 2;
  }
  const paths = sessionIds.map((id) => [id, transcriptPath(id)]);
  const unknown = paths.filter(([, path]) => !path).map(([id]) => id);
  if (unknown.length) {
    console.error(`no transcript for ${unknown.join(', ')}`);
    return 1;
  }
  const transcripts = paths.flatMap(([id, path]) => [
    { label: id, path },
    ...subagentsOf(path).map((a) => ({ label: `${id}/${a.id}${a.meta?.agentType ? ` (${a.meta.agentType})` : ''}`, path: a.path })),
  ]);
  const total = {};
  for (const { label, path } of transcripts) {
    const load = loadOf(new Tail(path).read());
    for (const [key, value] of Object.entries(load)) total[key] = (total[key] ?? 0) + value;
    console.log(row(label, load));
  }
  console.log(row('total', total));
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
