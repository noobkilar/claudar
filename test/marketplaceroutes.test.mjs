import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { marketplaceRoutes } from '../server/marketplaceroutes.mjs';
import { createMarketplaces, DEFAULT_CATALOG } from '../server/marketplaces.mjs';
import { fresh, repo, addonFiles, cloneFrom } from './helpers-gitrepo.mjs';

function world({ server = false, isService = true } = {}) {
  const extra = server ? { server: 'server.mjs' } : {};
  const remotes = { [DEFAULT_CATALOG]: repo({ 'marketplace.json': JSON.stringify({ name: 'Official', addons: [{ id: 'hello-x', path: 'hello-x' }] }), ...addonFiles('hello-x', extra, 'hello-x/'), ...(server ? { 'hello-x/server.mjs': 'export const activate = () => ({});\n' } : {}) }) };
  const addonsDir = fresh();
  const calls = [];
  const clone = cloneFrom(remotes);
  const markets = createMarketplaces({ stateDir: fresh(), addonsDir, state: {}, save: () => {}, clone });
  const routes = marketplaceRoutes({ markets, addonsDir, clone, isService: async () => isService, restart: () => calls.push('restart'), reload: async (id) => calls.push(`reload ${id}`), enable: (id) => calls.push(`on ${id}`) });
  const call = (key, body = {}, headers = { 'sec-fetch-mode': 'cors' }) => routes[key]({ req: { headers }, body, url: new URL('http://x/marketplace') });
  return { call, calls, addonsDir };
}

test('a call that is not from the page changes nothing', async () => {
  const w = world();
  for (const key of ['POST /marketplace/catalogs', 'POST /marketplace/catalogs/remove', 'POST /marketplace/preview', 'POST /marketplace/install', 'POST /marketplace/remove']) {
    assert.equal((await w.call(key, {}, {})).status, 403, key);
  }
});

test('install places exactly what the preview showed, once', async () => {
  const w = world();
  const { json: preview } = await w.call('POST /marketplace/preview', { catalog: DEFAULT_CATALOG, id: 'hello-x' });
  assert.equal(preview.manifest.id, 'hello-x');
  assert.equal(preview.isUpdate, false);
  assert.ok(!existsSync(join(w.addonsDir, 'hello-x')));
  const { json } = await w.call('POST /marketplace/install', { token: preview.token });
  assert.equal(json.restart, 'none');
  assert.ok(existsSync(join(w.addonsDir, 'hello-x', 'web.js')));
  assert.deepEqual(w.calls, ['on hello-x', 'reload hello-x']);
  assert.equal((await w.call('POST /marketplace/install', { token: preview.token })).status, 400);
});

test('an update or removal of an addon with a server module restarts, or says to', async () => {
  for (const [isService, expected] of [[true, 'restarting'], [false, 'manual']]) {
    const w = world({ server: true, isService });
    const install = async () => w.call('POST /marketplace/install', { token: (await w.call('POST /marketplace/preview', { catalog: DEFAULT_CATALOG, id: 'hello-x' })).json.token });
    assert.equal((await install()).json.restart, 'none');
    assert.equal((await install()).json.restart, expected);
    const { json } = await w.call('POST /marketplace/remove', { id: 'hello-x' });
    assert.equal(json.restart, expected);
    assert.ok(!existsSync(join(w.addonsDir, 'hello-x')));
  }
});

test('a server module this process already ran needs a restart before it runs again', async () => {
  const w = world({ server: true, isService: false });
  const install = async () => (await w.call('POST /marketplace/install', { token: (await w.call('POST /marketplace/preview', { catalog: DEFAULT_CATALOG, id: 'hello-x' })).json.token })).json.restart;
  assert.equal(await install(), 'none');
  await w.call('POST /marketplace/remove', { id: 'hello-x' });
  w.calls.length = 0;
  assert.equal(await install(), 'manual');
  assert.deepEqual(w.calls, ['on hello-x']);
});

test('the preview shows the rules and skills the addon gives, in full', async () => {
  const skill = '---\ndescription: Count them\n---\nHow.\n';
  const remotes = { [DEFAULT_CATALOG]: repo({ 'marketplace.json': JSON.stringify({ name: 'O', addons: [{ id: 'hello-x', path: 'hello-x' }] }), ...addonFiles('hello-x', { rules: ['rules/use.md'], skills: ['skills/hello-x-count'] }, 'hello-x/'), 'hello-x/rules/use.md': 'Count.\n', 'hello-x/skills/hello-x-count/SKILL.md': skill }) };
  const addonsDir = fresh();
  const clone = cloneFrom(remotes);
  const routes = marketplaceRoutes({ markets: createMarketplaces({ stateDir: fresh(), addonsDir, state: {}, save: () => {}, clone }), addonsDir, clone, isService: async () => true, restart() {}, reload: async () => {}, enable() {} });
  const { json } = await routes['POST /marketplace/preview']({ req: { headers: { 'sec-fetch-mode': 'cors' } }, body: { catalog: DEFAULT_CATALOG, id: 'hello-x' }, url: new URL('http://x/marketplace') });
  assert.deepEqual(json.rules, [{ path: 'rules/use.md', text: 'Count.\n' }]);
  assert.deepEqual(json.skills, [{ name: 'hello-x-count', description: 'Count them', text: skill }]);
});
