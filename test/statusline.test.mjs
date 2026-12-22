import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderStatusLine } from '../server/statusline.mjs';

test('the status line is the user\'s own script run on the input Claude Code last gave it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sl-'));
  const script = join(dir, 'statusline.sh');
  writeFileSync(script, '#!/usr/bin/env bash\ninput=$(cat)\nprintf "model %s\\n" "$(jq -r .model.display_name <<<"$input")"\n');
  chmodSync(script, 0o755);
  const sid = '617e43bf-a521-47e6-9c3a-1f62bdb4445d';
  writeFileSync(join(dir, `${sid}.input.json`), JSON.stringify({ session_id: sid, model: { display_name: 'Opus 5.5' } }));
  assert.equal(await renderStatusLine(sid, { dir, script }), 'model Opus 5.5');
  assert.equal(await renderStatusLine('not-a-session', { dir, script }), null);
  assert.equal(await renderStatusLine('00000000-0000-0000-0000-000000000000', { dir, script }), null);
});
