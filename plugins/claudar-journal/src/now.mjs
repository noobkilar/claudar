// The other Claude sessions of this workstation, as they stand now: what each one is on and what it
// was last asked. Read from the activity log every session already writes, so nothing registers.

const RECENT_FILES = 5;

// digests: per session, digestAll() of its transcripts over the window. A session with a transcript
// and no title is headless (a tool's `claude -p`), the same rule as the day model's `automated`.
export function sessionsNow({ lines, digests, now, windowMs, self = null }) {
  const bySession = new Map();
  for (const line of [...lines].sort((a, b) => (a.at < b.at ? -1 : 1))) {
    if (!bySession.has(line.session)) bySession.set(line.session, []);
    bySession.get(line.session).push(line);
  }
  const out = [];
  for (const [session, own] of bySession) {
    const last = own.at(-1);
    if (session === self || Date.parse(last.at) < now - windowMs) continue;
    const d = digests[session] ?? {};
    if (d.found && !d.title) continue;
    const files = [];
    for (const { file } of [...(d.edits ?? [])].reverse()) if (!files.includes(file) && files.push(file) >= RECENT_FILES) break;
    out.push({
      session,
      title: d.title ?? null,
      state: last.event === 'Stop' ? 'waiting' : 'working',
      lastAt: last.at,
      repo: last.repo ?? null,
      branch: last.branch || null,
      ticket: own.findLast((l) => l.ticket)?.ticket ?? null,
      cwd: d.cwd ?? null,
      lastPrompt: d.lastPrompt ?? null,
      files,
    });
  }
  return out.sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
}
