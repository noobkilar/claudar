import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// The Claude layer update and the secrets its run or a session asks for.
export function updateRoutes({ composeDir, secrets, updateStatus, updater, selfUpdate }) {
  return {
    // Claudar itself: this checkout against origin/main, and the run that fast-forwards it.
    'GET /claudar/update': async ({ url }) => ({ json: await selfUpdate.read({ force: url.searchParams.get('check') === '1' }) }),
    'POST /claudar/update/run': async () => {
      const status = await selfUpdate.read();
      if (!status.canUpdate) return { status: 409, json: { code: status.reason ?? 'unreadable' } };
      return { status: 202, json: { run: selfUpdate.start() } };
    },
    'GET /claudar/update/log': async ({ url }) => ({ json: selfUpdate.log(Number(url.searchParams.get('after') ?? 0)) }),
    'GET /updates': async () => ({ json: { ...(await updateStatus.read()), run: updater.state() } }),
    'POST /updates/run': async () => ({ status: 202, json: { run: updater.start() } }),
    'GET /updates/log': async ({ url }) => ({ json: updater.log(Number(url.searchParams.get('after') ?? 0)) }),
    // What « Mettre à jour » runs, read from the checkout it runs in.
    'GET /updates/script': async () => {
      const path = join(composeDir, 'scripts', 'setup.sh');
      return { json: { path, command: 'bash scripts/setup.sh --yes', cwd: composeDir, text: existsSync(path) ? readFileSync(path, 'utf8') : null } };
    },
    // Secrets typed in the page rather than in a session (bin/claudar-secret, bin/claudar-askpass).
    // The ask holds the request open until the page answers; only a sudo ask hands the value back.
    'GET /secrets': async () => ({ json: secrets.pending() }),
    'POST /secrets/ask': async ({ body }) => {
      try {
        return { json: await secrets.ask({ kind: body.kind, label: body.label, dest: body.dest, sessionId: typeof body.sessionId === 'string' ? body.sessionId.slice(0, 64) : null }) };
      } catch (err) {
        return { status: 400, json: { status: 'refused', why: err.message } };
      }
    },
    'POST /secrets/answer': async ({ body }) => ({ json: { isDone: secrets.answer(String(body.id ?? ''), body.value) } }),
    'POST /secrets/cancel': async ({ body }) => ({ json: { isDone: secrets.cancel(String(body.id ?? '')) } }),
  };
}
