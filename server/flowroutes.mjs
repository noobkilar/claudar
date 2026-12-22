// What claudar-gate calls; the server's own secret, Host and Origin checks guard them.
export function flowRoutes({ engine }) {
  const sessionOf = (body) => String(body.sessionId ?? '');
  return {
    'POST /flow/command': async ({ body }) => ({ json: engine.command(sessionOf(body), body.gate) }),
    'POST /flow/proof': async ({ body }) => ({ json: await engine.proof(sessionOf(body), body) }),
    'POST /flow/merge': async ({ body }) => ({ json: await engine.merge(sessionOf(body)) }),
    'POST /flow/ledger': async ({ body }) => ({ json: await engine.ledger(body.repo ?? null) }),
    'POST /flow/show': async ({ body }) => ({ json: await engine.show(sessionOf(body)) }),
  };
}
