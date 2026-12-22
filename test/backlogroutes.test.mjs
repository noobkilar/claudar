import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBacklog } from '../server/backlog.mjs';
import { backlogRoutes } from '../server/backlogroutes.mjs';

test('the routes answer 201, 200, 204 and 404, and announce each write', async () => {
  const sent = [];
  const routes = backlogRoutes({ backlog: createBacklog({ dir: mkdtempSync(join(tmpdir(), 'backlog-')) }), broadcast: (event, data) => sent.push([event, data.tasks.length]) });
  const added = await routes['POST /backlog']({ body: { title: 'a' } });
  assert.equal(added.status, 201);
  const { id } = added.json.task;
  assert.equal((await routes['POST /backlog/update']({ body: { id, status: 'done' } })).json.task.status, 'done');
  assert.equal((await routes['GET /backlog']({})).json.tasks.length, 1);
  assert.equal((await routes['POST /backlog/delete']({ body: { id } })).status, 204);
  assert.equal((await routes['POST /backlog/delete']({ body: { id } })).status, 404);
  assert.equal((await routes['POST /backlog/update']({ body: { id } })).status, 404);
  assert.deepEqual(sent, [['backlog', 1], ['backlog', 1], ['backlog', 0]]);
});
