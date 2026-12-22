export function rulesOf(line) {
  const a = line?.type === 'attachment' ? line.attachment : null;
  if (!a) return [];
  const at = line.timestamp;
  if (a.type === 'instructions') return (a.files ?? []).filter((f) => f?.path).map((f) => ({ at, path: f.path, type: f.type ?? 'Project', reason: a.reason ?? null }));
  if (a.type === 'nested_memory' && a.path) return [{ at, path: a.path, type: 'Nested', reason: null }];
  return [];
}

// Why each rule load happened. A load is an attachment line; walking its parents through the other
// attachments reaches the event that caused it: the first prompt (start), a later prompt after a
// relaunch (resume), a compaction boundary (compact), or the tool result of a file read, whose path
// is what a path-scoped rule matched (read). A parent written later in the file is waited for.
const MAX_WALK = 40;
export function createRuleTracker() {
  const nodes = new Map();
  const toolUses = new Map();
  const waiting = new Map();
  let hasConversation = false;

  function causeOf(uuid) {
    let node = nodes.get(uuid);
    for (let i = 0; node && node.kind === 'attachment' && i < MAX_WALK; i += 1) node = nodes.get(node.parent);
    if (!node) return null;
    if (node.kind === 'compact') return { kind: 'compact' };
    if (node.kind === 'result') {
      const use = toolUses.get(node.toolUseId);
      return { kind: 'read', tool: use?.name ?? null, file: use?.file ?? null, command: use?.command ?? null };
    }
    if (node.kind === 'prompt') return { kind: node.isFirst ? 'start' : 'resume' };
    return { kind: 'other' };
  }
  const missingOf = (uuid) => {
    let id = uuid;
    for (let i = 0; i < MAX_WALK; i += 1) {
      const node = nodes.get(id);
      if (!node) return id;
      if (node.kind !== 'attachment') return null;
      id = node.parent;
    }
    return null;
  };

  return {
    push(line) {
      const content = Array.isArray(line?.message?.content) ? line.message.content : null;
      let kind = 'other';
      if (line?.type === 'attachment') kind = 'attachment';
      else if (line?.type === 'system' && line.subtype === 'compact_boundary') kind = 'compact';
      else if (line?.type === 'user' && content?.some((c) => c?.type === 'tool_result')) kind = 'result';
      else if (line?.type === 'user') kind = 'prompt';
      for (const c of content ?? []) if (c?.type === 'tool_use') toolUses.set(c.id, { name: c.name, file: c.input?.file_path ?? c.input?.notebook_path ?? c.input?.path ?? null, command: typeof c.input?.command === 'string' ? c.input.command.slice(0, 200) : null });
      if (line?.uuid) nodes.set(line.uuid, { kind, parent: line.parentUuid ?? null, isFirst: kind === 'prompt' && !hasConversation, toolUseId: kind === 'result' ? content.find((c) => c?.type === 'tool_result')?.tool_use_id : null });
      if (kind === 'prompt' || line?.type === 'assistant') hasConversation = true;
      const out = [];
      const loads = rulesOf(line);
      if (loads.length) {
        const reasonKind = line.attachment?.reason === 'session_start' ? { kind: 'start' } : null;
        const missing = reasonKind ? null : missingOf(line.parentUuid);
        if (missing) waiting.set(missing, [...(waiting.get(missing) ?? []), { loads, from: line.parentUuid }]);
        else out.push(...loads.map((l) => ({ ...l, why: reasonKind ?? causeOf(line.parentUuid) ?? { kind: 'other' } })));
      }
      const resolved = line?.uuid ? waiting.get(line.uuid) : null;
      if (resolved) {
        waiting.delete(line.uuid);
        for (const w of resolved) out.push(...w.loads.map((l) => ({ ...l, why: causeOf(w.from) ?? { kind: 'other' } })));
      }
      return out;
    },
  };
}
