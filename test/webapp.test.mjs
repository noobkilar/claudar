import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from '../server/http.mjs';

async function start() {
  const hub = new EventEmitter();
  hub.rows = () => ({ attended: [], unattended: [] });
  const server = createServer({ hub, herdr: {}, state: { secret: 'a'.repeat(64) }, saveState: () => {}, pageHtml: () => '', extensionId: 'abc' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('the manifest makes the page installable, without the secret', async () => {
  const { server, base } = await start();
  const res = await fetch(`${base}/manifest.webmanifest`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^application\/manifest\+json/);
  const manifest = await res.json();
  assert.equal(manifest.name, 'Claudar');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.deepEqual(manifest.icons.map((i) => i.sizes), ['192x192', '512x512']);
  server.close();
});

test('every icon of the manifest is served at its declared size', async () => {
  const { server, base } = await start();
  const { icons } = await (await fetch(`${base}/manifest.webmanifest`)).json();
  for (const icon of icons) {
    const res = await fetch(`${base}${icon.src}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    const png = Buffer.from(await res.arrayBuffer());
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  }
  server.close();
});

test('the page links the manifest', () => {
  assert.match(readFileSync(new URL('../web/page.html', import.meta.url), 'utf8'), /<link rel="manifest" href="\/manifest\.webmanifest">/);
});
