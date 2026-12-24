import { test } from 'node:test';
import assert from 'node:assert/strict';

const node = (tag) => ({
  tag, attrs: {}, listeners: {}, children: [],
  setAttribute(k, v) { this.attrs[k] = v; },
  addEventListener(k, f) { this.listeners[k] = f; },
  append(...c) { this.children.push(...c); },
  remove() {},
});
globalThis.Node = Object;
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.window = { CLAUDAR_SECRET: 's' };
globalThis.document = { createElement: node, body: node('body'), querySelectorAll: () => [] };
globalThis.AbortSignal ??= { timeout: () => undefined };

const calls = [];
let reply = { status: 204, body: null };
globalThis.fetch = async (path, init) => {
  calls.push([init.method, path, init.body]);
  return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
};

const { orchestratorExtras } = await import('../web/orchestrator.js');
const { trustBlock, heldAlone, heldLine, forgetUnheld } = await import('../web/held.js');
const { S } = await import('../web/api.js');

const text = (n) => (typeof n === 'string' ? n : (n.children ?? []).map(text).join(''));
const buttons = (n) => (n.tag === 'button' ? [n] : (n.children ?? []).filter((c) => typeof c !== 'string').flatMap(buttons));
const child = { pane: 'w2:p23', name: 'sample' };
const dialog = { path: '/home/x/projects/sample' };

test('the block asks about the folder and warns about its settings', () => {
  const block = trustBlock(child, dialog, { rerender: () => {}, onChanged: () => {} });
  assert.match(text(block), /Faire confiance à tout le dossier \/home\/x\/projects\/sample \?/);
  assert.match(text(block), /Ses réglages peuvent lancer des commandes/);
  assert.deepEqual(buttons(block).map(text), ['Faire confiance', 'Ouvrir l’onglet']);
});

test('Faire confiance posts the path the developer saw, then redraws', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  calls.length = 0;
  reply = { status: 204, body: null };
  let isRedrawn = false;
  const block = trustBlock(child, dialog, { rerender: () => {}, onChanged: () => { isRedrawn = true; } });
  await buttons(block)[0].listeners.click();
  assert.deepEqual(calls[0], ['POST', '/held/trust', JSON.stringify({ pane: 'w2:p23', path: dialog.path })]);
  assert.ok(isRedrawn);
});

test('a changed dialog toasts and reloads the dialog without typing', async () => {
  calls.length = 0;
  reply = { status: 409, body: { code: 'changed' } };
  const block = trustBlock(child, dialog, { rerender: () => {}, onChanged: () => {} });
  await buttons(block)[0].listeners.click();
  assert.equal(calls[0][0], 'POST');
  assert.equal(calls[1][1], '/held/trust?pane=w2%3Ap23');
  assert.match(text(document.body.children.at(-1)), /Le dialogue a changé, regarde l’onglet\./);
});

test('Ouvrir l’onglet focuses the pane', async () => {
  calls.length = 0;
  reply = { status: 204, body: null };
  await buttons(trustBlock(child, dialog, { rerender: () => {}, onChanged: () => {} }))[1].listeners.click();
  assert.deepEqual(calls[0], ['POST', '/held/focus', JSON.stringify({ pane: 'w2:p23' })]);
});

const tick = () => new Promise((r) => setTimeout(r, 0));
const held = { pane: 'w2:p30', repo: 'held', isHeld: true };
const setHeld = (...children) => {
  S.orchestrator = { orchestrators: [{ id: 'o', pane: 'w1:p1', isDetected: false, children }], proposals: [] };
};
const render = () => (forgetUnheld(S.orchestrator.orchestrators), orchestratorExtras({ pane: 'w1:p1' }, [], () => {}));
const gets = () => calls.filter(([m]) => m === 'GET').length;
const answerGet = (status, body) => {
  globalThis.fetch = async (path, init) => {
    calls.push([init.method, path, init.body]);
    if (path === '/orchestrator') return { ok: true, status: 200, json: async () => S.orchestrator };
    return { ok: status < 400, status, json: async () => body };
  };
};

test('one GET per held pane across renders while the first is pending, then the block', async () => {
  calls.length = 0;
  setHeld(held);
  let release;
  globalThis.fetch = (path, init) => new Promise((r) => {
    calls.push([init.method, path, init.body]);
    release = () => r({ ok: true, status: 200, json: async () => ({ dialog }) });
  });
  render(); render(); render();
  assert.equal(gets(), 1);
  release();
  await tick();
  assert.equal(render()[0].className, 'trust-block');
  assert.equal(gets(), 1);
  setHeld();
  render();
});

test('a null dialog falls through to the plain held line, read once', async () => {
  calls.length = 0;
  setHeld(held);
  answerGet(200, { dialog: null });
  render();
  await tick();
  const [line] = render();
  assert.equal(line.className, 'ui-btn sub-line is-unseen');
  assert.match(text(line), /t’attend dans son onglet/);
  render();
  assert.equal(gets(), 1);
  setHeld();
  render();
});

test('a failed GET is not retried by renders, only once the pane stops being held', async () => {
  calls.length = 0;
  setHeld(held);
  answerGet(500, null);
  render();
  await tick();
  render(); render();
  assert.equal(gets(), 1);
  setHeld();
  render();
  setHeld(held);
  answerGet(200, { dialog });
  render();
  assert.equal(gets(), 2);
  await tick();
  setHeld();
  render();
});

test('once answered the line says it starts, without reading the pane again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  calls.length = 0;
  setHeld(held);
  answerGet(200, { dialog });
  render();
  await new Promise((r) => setImmediate(r));
  const [block] = render();
  answerGet(204, null);
  await buttons(block)[0].listeners.click();
  assert.match(text(render()[0]), /held · démarre…/);
  assert.equal(calls.filter(([, path]) => path.startsWith('/held/trust?')).length, 1);
  setHeld();
  render();
});

test('a session held on another dialog after the answer says it waits', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = () => new Promise((r) => setImmediate(r));
  setHeld(held);
  answerGet(200, { dialog });
  render();
  await flush();
  const [block] = render();
  answerGet(204, null);
  await buttons(block)[0].listeners.click();
  assert.match(text(render()[0]), /held · démarre…/);
  answerGet(200, { dialog: null });
  t.mock.timers.tick(3000);
  await flush();
  assert.match(text(render()[0]), /held · t’attend dans son onglet/);
  setHeld();
  render();
});

test('a held session no orchestrator shows is drawn alone, another one is not drawn twice', async () => {
  S.rows.held = [{ pane: 'w3:p2', cwd: '/srv/autopilot', workspaceId: 'w3' }, { pane: 'w2:p30', cwd: '/srv/held', workspaceId: 'w2' }];
  setHeld(held);
  assert.deepEqual(heldAlone(S.orchestrator.orchestrators).map((h) => h.pane), ['w3:p2']);
  answerGet(200, { dialog });
  let redraws = 0;
  const draw = () => heldLine({ pane: 'w3:p2', name: 'autopilot' }, { rerender: () => { redraws += 1; } });
  assert.match(text(draw()), /autopilot · t’attend dans son onglet/);
  await tick();
  assert.equal(redraws, 1);
  assert.match(text(draw()), /autopilot · Faire confiance à tout le dossier/);
  S.rows.held = [];
  setHeld();
  forgetUnheld([]);
});

test('a failed trust toasts by status', async () => {
  answerGet(404, { code: 'gone' });
  await buttons(trustBlock(child, dialog, { rerender: () => {}, onChanged: () => {} }))[0].listeners.click();
  assert.match(text(document.body.children.at(-1)), /Son onglet n’existe plus\./);
});
