import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHerdrClient } from '../server/herdr.mjs';

function fakeHerdr(handle) {
  const socketPath = join(mkdtempSync(join(tmpdir(), 'herdr-')), 's.sock');
  const received = [];
  const sockets = new Set();
  const server = createServer((socket) => {
    sockets.add(socket);
    let buf = '';
    socket.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const req = JSON.parse(buf.slice(0, i));
        buf = buf.slice(i + 1);
        received.push(req);
        handle(req, (reply) => socket.write(`${JSON.stringify({ id: req.id, ...reply })}\n`), socket);
      }
    });
  });
  return new Promise((resolve) => server.listen(socketPath, () => resolve({ socketPath, received, server, dropAll: () => sockets.forEach((s) => s.destroy()) })));
}

test('matches replies to requests by id', async () => {
  const held = [];
  const fake = await fakeHerdr((req, reply) => {
    held.push([req, reply]);
    if (held.length === 2) held.reverse().forEach(([r, send]) => send({ result: { echo: r.params.n } }));
  });
  const c = createHerdrClient({ socketPath: fake.socketPath });
  const [a, b] = await Promise.all([c.request('x', { n: 1 }), c.request('x', { n: 2 })]);
  assert.deepEqual([a.echo, b.echo], [1, 2]);
  c.close();
  fake.server.close();
});

test('prompt sends text verbatim', async () => {
  const fake = await fakeHerdr((req, reply) => reply({ result: { type: 'ok' } }));
  const c = createHerdrClient({ socketPath: fake.socketPath });
  const text = "l'été\n\"x\" $(rm -rf ~) `id`";
  await c.prompt('w1:p1', text);
  assert.equal(fake.received[0].method, 'agent.prompt');
  assert.deepEqual(fake.received[0].params, { target: 'w1:p1', text });
  c.close();
  fake.server.close();
});

test('an error reply rejects with its code', async () => {
  const fake = await fakeHerdr((req, reply) => reply({ error: { code: 'agent_blocked', message: 'blocked' } }));
  const c = createHerdrClient({ socketPath: fake.socketPath });
  await assert.rejects(c.prompt('w1:p1', 'x'), (e) => e.code === 'agent_blocked');
  c.close();
  fake.server.close();
});

test('a closed socket rejects pending requests with unavailable and the next request reconnects', async () => {
  let drop = true;
  const fake = await fakeHerdr((req, reply, socket) => {
    if (drop) {
      drop = false;
      socket.destroy();
    } else reply({ result: { snapshot: { agents: [{ pane_id: 'w1:p1' }], panes: [], tabs: [] } } });
  });
  const c = createHerdrClient({ socketPath: fake.socketPath });
  await assert.rejects(c.snapshot(), (e) => e.code === 'unavailable');
  const snap = await c.snapshot();
  assert.equal(snap.agents[0].pane_id, 'w1:p1');
  c.close();
  fake.server.close();
});

test('a missing socket rejects with unavailable', async () => {
  const c = createHerdrClient({ socketPath: '/nonexistent/herdr.sock' });
  await assert.rejects(c.snapshot(), (e) => e.code === 'unavailable');
  c.close();
});

test('a herdr that closes the connection after each reply still answers concurrent requests', async () => {
  const fake = await fakeHerdr((req, reply, socket) => {
    setTimeout(() => {
      reply({ result: { echo: req.params.n } });
      socket.end();
    }, req.params.n === 1 ? 10 : 40);
  });
  const c = createHerdrClient({ socketPath: fake.socketPath });
  const [a, b] = await Promise.all([c.request('session.snapshot', { n: 1 }), c.request('agent.prompt', { n: 2 })]);
  assert.deepEqual([a.echo, b.echo], [1, 2]);
  c.close();
  fake.server.close();
});
