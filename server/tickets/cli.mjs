// How a source reads through a forge's command line, which holds the credentials.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function runCli(file, args, { env = {} } = {}) {
  const { stdout } = await run(file, args, { env: { ...process.env, ...env }, timeout: 20_000, maxBuffer: 10 * 1024 * 1024 });
  return stdout;
}

export function whyOf(err) {
  if (err?.code === 'ENOENT') return 'no_cli';
  const said = String(err?.stderr ?? '');
  if (err?.code === 4 || /auth login|authentication|not logged in|\b401\b/i.test(said)) return 'not_signed_in';
  const status = /HTTP (\d{3})/.exec(said)?.[1];
  return status ? `http_${status}` : 'network';
}

// Several reads into one: what was read is kept, a ticket read twice stays one.
export async function gather(reads) {
  const results = await Promise.all(reads.map((read) => read().then(
    (value) => (Array.isArray(value) ? { tickets: value, why: null } : value),
    (err) => ({ tickets: [], why: whyOf(err) }),
  )));
  const byId = new Map();
  for (const t of results.flatMap((r) => r.tickets)) byId.set(t.id, { ...t, isMine: t.isMine || Boolean(byId.get(t.id)?.isMine) });
  const failed = results.filter((r) => r.why);
  const isAllLost = failed.length === results.length && failed.every((r) => r.why !== 'partial');
  return { tickets: [...byId.values()], why: !failed.length ? null : isAllLost ? failed[0].why : 'partial' };
}
