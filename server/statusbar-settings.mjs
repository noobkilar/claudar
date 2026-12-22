import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { normalizeStatusbar, renderStatusbar, WIDGETS, PRESETS, applyPreset } from './statusbar.mjs';
import { statusDir } from './limits.mjs';
import { readUsageCache } from './ccusage.mjs';

// Where the status bar's choices are kept, and the one switch that points Claude Code at it.
export const CLAUDAR_STATUSLINE = '~/.local/bin/claudar-statusline';

const USAGE_WIDGETS = new Set(['todayCost', 'blockCost', 'burnRate', 'blockProjection', 'weekCost', 'monthCost']);

function readJson(path, fallback) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; }
}

function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}

export function createStatusbarSettings({ stateDir, claudeSettings = join(process.env.CLAUDE_HOME || join(homedir(), '.claude'), 'settings.json'), status = statusDir() }) {
  const file = join(stateDir, 'statusbar.json');
  const saved = () => readJson(file, {});
  const commandNow = () => readJson(claudeSettings, {})?.statusLine?.command ?? null;
  const isActive = () => String(commandNow() ?? '').includes('claudar-statusline');

  // The session's last status-line input, or the newest one when it has none yet.
  function inputOf(sessionId) {
    const own = /^[0-9a-f-]{36}$/.test(String(sessionId ?? '')) ? join(status, `${sessionId}.input.json`) : null;
    if (own && existsSync(own)) return readJson(own, {});
    return {};
  }

  return {
    state: () => ({
      config: normalizeStatusbar(saved().config),
      // Claudar page's own bar; absent means the page shows the terminal's line.
      pageConfig: normalizeStatusbar(saved().pageConfig ?? saved().config),
      isPageCustom: Boolean(saved().pageConfig),
      widgets: Object.entries(WIDGETS).map(([key, w]) => ({ key, label: w.label })),
      presets: Object.entries(PRESETS).map(([key, p]) => ({ key, label: p.label })),
      isActive: isActive(),
      command: commandNow(),
    }),
    save(config, target = 'terminal') {
      const next = { ...saved(), [target === 'page' ? 'pageConfig' : 'config']: normalizeStatusbar(config) };
      writeJsonAtomic(file, next);
      return this.state();
    },
    preset(name, target = 'terminal') {
      const base = target === 'page' ? saved().pageConfig ?? saved().config : saved().config;
      return this.save(applyPreset(base, name), target);
    },
    resetPage() {
      const { pageConfig, ...rest } = saved();
      writeJsonAtomic(file, rest);
      return this.state();
    },
    usesUsage() {
      const shown = [saved().pageConfig, isActive() ? saved().config : null].filter(Boolean).flatMap((c) => normalizeStatusbar(c).widgets);
      return shown.some((w) => w.isOn && USAGE_WIDGETS.has(w.key));
    },
    pageLine(sessionId) {
      const config = saved().pageConfig ?? (isActive() ? saved().config : null);
      if (config === null) return null;
      return renderStatusbar(inputOf(sessionId), normalizeStatusbar(config), { usage: readUsageCache() });
    },
    preview: ({ sessionId, config }) => ({ line: renderStatusbar(inputOf(sessionId), config ? normalizeStatusbar(config) : saved().config, { usage: readUsageCache() }) }),
    adoptIfNone() {
      const settings = existsSync(claudeSettings) ? readJson(claudeSettings, null) : {};
      if (!settings || typeof settings !== 'object' || settings.statusLine) return false;
      writeJsonAtomic(claudeSettings, { ...settings, statusLine: { type: 'command', command: CLAUDAR_STATUSLINE } });
      return true;
    },
    // Only on the developer's click: points statusLine at Claudar's renderer, keeping the command it
    // replaces so the switch back restores exactly that.
    use(isOn) {
      const settings = readJson(claudeSettings, null);
      if (!settings || typeof settings !== 'object') throw Object.assign(new Error('settings.json unreadable'), { status: 409, code: 'settings_unreadable' });
      const current = settings.statusLine ?? null;
      const kept = saved();
      if (isOn && !isActive()) {
        writeJsonAtomic(file, { ...kept, previous: current });
        settings.statusLine = { ...(current ?? {}), type: 'command', command: CLAUDAR_STATUSLINE };
      } else if (!isOn && isActive()) {
        if (kept.previous) settings.statusLine = kept.previous; else delete settings.statusLine;
      }
      writeJsonAtomic(claudeSettings, settings);
      return this.state();
    },
  };
}
