
// The boards kept in the header, and what moves with the page between origins.
export function boardRoutes({ boards, broadcast, uiCarry }) {
  const boardsChanged = async () => { const list = boards.list(); broadcast('boards', list); return { json: list }; };
  return {
    'GET /boards': async () => ({ json: boards.list() }),
    'POST /boards/add': async ({ body }) => { await boards.add(body.url); return boardsChanged(); },
    'POST /boards/rename': async ({ body }) => { boards.rename(String(body.id ?? ''), body.title); return boardsChanged(); },
    'POST /boards/remove': async ({ body }) => { boards.remove(String(body.id ?? '')); return boardsChanged(); },
    'POST /boards/move': async ({ body }) => { boards.move(String(body.id ?? ''), body.toIndex); return boardsChanged(); },
    'POST /boards/title': async ({ body }) => (boards.reportTitle(String(body.url ?? ''), body.title) ? boardsChanged() : { status: 204 }),
    'POST /ui-carry': async ({ body }) => { uiCarry.put(body.items); return { status: 204 }; },
    'GET /ui-carry': async () => ({ json: uiCarry.take() }),
  };
}
