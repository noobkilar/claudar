import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderStatusbar, normalizeStatusbar } from '../server/statusbar.mjs';
import { createStatusbarSettings } from '../server/statusbar-settings.mjs';

const plain = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const INPUT = {
  model: { display_name: 'Opus 5.5' }, effort: { level: 'medium' },
  context_window: { used_percentage: 35, context_window_size: 1_000_000, current_usage: { input_tokens: 10, cache_read_input_tokens: 139_990 } },
  rate_limits: { five_hour: { used_percentage: 26, resets_at: 1_000_000 + 2 * 3600 + 58 * 60 }, seven_day: { used_percentage: 29 } },
  cost: { total_cost_usd: 4.08, total_lines_added: 3, total_lines_removed: 1 },
  prompt_cache: { warm: true, hit_ratio: 0.89 }, workspace: { current_dir: '/x' }, session_name: 'audit',
};
const opts = { now: 1_000_000_000, git: () => ({ branch: 'main', isDirty: true }) };

test('the default bar reads like the one in the terminal today', () => {
  assert.equal(plain(renderStatusbar(INPUT, null, opts)), 'Opus 5.5 · medium │ ctx 35% 140k/400k avant compact │ 5h 26% ↻2h58 │ 7d 29% │ $4.08 │ +3/-1 │ cache warm 89% │ ⎇ main* │ PgUp/PgDn défiler · Ctrl+End fin');
});

test('widgets follow the chosen order, the off ones are left out, and a cold cache shows', () => {
  const config = { widgets: [{ key: 'sessionName', isOn: true }, { key: 'cache', isOn: true }, { key: 'model', isOn: false }], separator: ' · ', text: '' };
  assert.equal(plain(renderStatusbar({ ...INPUT, prompt_cache: { warm: false } }, config, opts)).split(' · ').slice(0, 2).join(' · '), 'audit · cache cold');
  assert.ok(!plain(renderStatusbar(INPUT, config, opts)).includes('Opus'));
});

test('an unknown widget is dropped and a new one joins at the end, off', () => {
  const n = normalizeStatusbar({ widgets: [{ key: 'nope' }, { key: 'cost', isOn: true }] });
  assert.equal(n.widgets[0].key, 'cost');
  assert.equal(n.widgets.find((w) => w.key === 'model').isOn, false);
});

test('switching the terminal to Claudar bar keeps the command it replaces, and switching back restores it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-'));
  const settingsPath = join(dir, 'settings.json');
  writeFileSync(settingsPath, JSON.stringify({ model: 'x', statusLine: { type: 'command', command: '~/.claude/statusline.sh', refreshInterval: 30 } }));
  const s = createStatusbarSettings({ stateDir: dir, claudeSettings: settingsPath, status: dir });
  assert.equal(s.use(true).isActive, true);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')).statusLine, { type: 'command', command: '~/.local/bin/claudar-statusline', refreshInterval: 30 });
  assert.equal(s.use(false).isActive, false);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), { model: 'x', statusLine: { type: 'command', command: '~/.claude/statusline.sh', refreshInterval: 30 } });
});

test('ccusage widgets read the cached summary, and the ccusage preset puts them on', async () => {
  const { applyPreset } = await import('../server/statusbar.mjs');
  const usage = { today: { cost: 136.6 }, block: { cost: 105.42, remainingMinutes: 40, costPerHour: 24.98, projectedCost: 122.08 }, week: { cost: 853.6 }, month: { cost: 900 } };
  const config = applyPreset(null, 'ccusage');
  assert.equal(plain(renderStatusbar(INPUT, config, { ...opts, usage })), 'Opus 5.5 · medium │ ctx 35% 140k/400k avant compact │ $4.08 │ jour $136.60 │ bloc $105.42 ↻0h40 │ 🔥 $25/h │ → $122 │ ⎇ main*');
  assert.ok(!plain(renderStatusbar(INPUT, config, { ...opts, usage: null })).includes('jour'), 'no cache, no figure');
});

test('Claudar bar has its own settings: saving it leaves the terminal bar alone, and none means the terminal line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-page-'));
  const settingsPath = join(dir, 'settings.json');
  writeFileSync(settingsPath, '{}');
  writeFileSync(join(dir, 'abcdef01-2345-6789-abcd-ef0123456789.input.json'), JSON.stringify(INPUT));
  const s = createStatusbarSettings({ stateDir: dir, claudeSettings: settingsPath, status: dir });
  const sid = 'abcdef01-2345-6789-abcd-ef0123456789';
  assert.equal(s.pageLine(sid), null, 'no claudar bar yet: the page shows the terminal line');
  const terminalBefore = s.state().config;
  const onlyModel = { ...terminalBefore, widgets: terminalBefore.widgets.map((w) => ({ ...w, isOn: w.key === 'model' })) };
  const after = s.save(onlyModel, 'page');
  assert.deepEqual(after.config, terminalBefore, 'the terminal bar is untouched');
  assert.equal(after.isPageCustom, true);
  assert.equal(plain(s.pageLine(sid)), 'Opus 5.5 · medium');
  s.resetPage();
  assert.equal(s.pageLine(sid), null);
  assert.equal(JSON.parse(readFileSync(settingsPath, 'utf8')).statusLine, undefined, 'the terminal settings are never written');
});
