import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heldRoutes } from '../server/heldroutes.mjs';

const dialog = (path, cursor = 'No, exit') => [
  ' Trust this folder?', '', ` ${path}`, '', ' Files here can run code without asking.', '',
  cursor === 'No, exit' ? ' ❯ No, exit' : '   No, exit',
  cursor === 'No, exit' ? '   Yes, I trust this folder' : ' ❯ Yes, I trust this folder', '', ' enter to confirm · esc to cancel',
].join('\n');

function setup({ text = dialog('/srv/repo'), children = [{ pane: 'w2:p3', sessionId: null }], rows = [], held = [], gone = false } = {}) {
  const typed = [];
  const focused = [];
  const routes = heldRoutes({
    allRows: () => rows,
    hub: { held: () => held },
    herdr: {
      focus: async (pane) => { if (gone) throw new Error('no agent'); focused.push(pane); },
      read: async () => { if (gone) throw new Error('no pane'); return text; },
      sendKeys: async (pane, keys) => { typed.push([pane, keys]); },
    },
    orchestrator: { list: () => [{ children }] },
  });
  return {
    typed,
    focused,
    focus: (pane) => routes['POST /held/focus']({ body: { pane } }),
    get: (pane) => routes['GET /held/trust']({ url: new URL(`http://x/held/trust?pane=${pane}`) }),
    post: (body) => routes['POST /held/trust']({ body }),
  };
}

test('GET returns the path of the trust dialog, null when the pane shows none', async () => {
  assert.deepEqual((await setup().get('w2:p3')).json, { dialog: { path: '/srv/repo' } });
  assert.deepEqual((await setup({ text: 'hello' }).get('w2:p3')).json, { dialog: null });
});

test('POST types the yes key then Enter when the dialog still shows the path', async () => {
  const { post, typed } = setup();
  assert.equal((await post({ pane: 'w2:p3', path: '/srv/repo' })).status, 204);
  assert.deepEqual(typed, [['w2:p3', ['Down', 'Enter']]]);
});

test('nothing is typed when the pane shows no trust dialog or another path', async () => {
  const none = setup({ text: dialog('/srv/repo', 'Yes') });
  assert.deepEqual([(await none.post({ pane: 'w2:p3', path: '/srv/repo' })).status, none.typed.length], [409, 0]);
  const other = setup();
  const res = await other.post({ pane: 'w2:p3', path: '/srv/else' });
  assert.deepEqual([res.status, res.json.code, other.typed.length], [409, 'changed', 0]);
});

test('a pane that is no child, has a session id or a row is refused on both routes', async () => {
  for (const options of [{ children: [] }, { children: [{ pane: 'w2:p3', sessionId: 's1' }] }, { rows: [{ pane: 'w2:p3' }] }]) {
    const { get, post, typed } = setup(options);
    assert.deepEqual([(await get('w2:p3')).status, (await get('w2:p3')).json.code], [400, 'not_held']);
    assert.equal((await post({ pane: 'w2:p3', path: '/srv/repo' })).status, 400);
    assert.equal(typed.length, 0);
  }
});

test('a pane herdr cannot read is gone', async () => {
  const { get, post } = setup({ gone: true });
  assert.equal((await get('w2:p3')).status, 404);
  assert.equal((await post({ pane: 'w2:p3', path: '/srv/repo' })).status, 404);
});

test('a session no orchestrator started is read, trusted and focused by its pane', async () => {
  const { get, post, focus, typed, focused } = setup({ children: [], held: [{ pane: 'w3:p2' }] });
  assert.deepEqual((await get('w3:p2')).json, { dialog: { path: '/srv/repo' } });
  assert.equal((await focus('w3:p2')).status, 204);
  assert.deepEqual([focused, typed], [['w3:p2'], []]);
  assert.equal((await post({ pane: 'w3:p2', path: '/srv/repo' })).status, 204);
  assert.deepEqual(typed, [['w3:p2', ['Down', 'Enter']]]);
  assert.equal((await focus('w3:p9')).status, 400);
});

test('focusing a held pane herdr lost says it is gone', async () => {
  assert.equal((await setup({ gone: true }).focus('w2:p3')).status, 404);
});
