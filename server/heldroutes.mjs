import { parseTrustDialog } from './trustdialog.mjs';

// A session waiting on a startup dialog has no session id, so no row: its pane alone names it.
export function heldRoutes({ allRows, herdr, hub, orchestrator }) {
  const isHeldChild = (pane) => orchestrator.list().some((o) => o.children.some((c) => c.pane === pane && !c.sessionId)) && !allRows().some((r) => r.pane === pane);
  const isHeldPane = (pane) => hub.held().some((h) => h.pane === pane) || isHeldChild(pane);
  const notHeld = { status: 400, json: { code: 'not_held' } };
  const gone = { status: 404, json: { code: 'gone' } };
  const readTrustDialog = async (pane) => {
    try {
      return { dialog: parseTrustDialog(await herdr.read(pane)) };
    } catch {
      return { failure: gone };
    }
  };
  return {
    'GET /held/trust': async ({ url }) => {
      const pane = String(url.searchParams.get('pane') ?? '');
      if (!isHeldPane(pane)) return notHeld;
      const { dialog, failure } = await readTrustDialog(pane);
      return failure ?? { json: { dialog: dialog && { path: dialog.path } } };
    },
    'POST /held/trust': async ({ body }) => {
      const pane = String(body.pane ?? '');
      if (!isHeldPane(pane)) return notHeld;
      const { dialog, failure } = await readTrustDialog(pane);
      if (failure) return failure;
      if (!dialog) return { status: 409, json: { code: 'not_trust_dialog' } };
      if (dialog.path !== body.path) return { status: 409, json: { code: 'changed' } };
      await herdr.sendKeys(pane, [dialog.yesKey, 'Enter']);
      return { status: 204 };
    },
    'POST /held/focus': async ({ body }) => {
      const pane = String(body.pane ?? '');
      if (!isHeldPane(pane)) return notHeld;
      try {
        await herdr.focus(pane);
      } catch {
        return gone;
      }
      return { status: 204 };
    },
  };
}
