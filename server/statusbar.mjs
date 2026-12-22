import { execFileSync } from 'node:child_process';

// The terminal's status line, built from widgets the developer picks and orders in Claudar. The same
// function renders the terminal (bin/claudar-statusline) and Claudar's preview, so what the
// settings show is what Claude Code prints.

const C = { dim: '\x1b[2m', reset: '\x1b[0m', red: '\x1b[31m', yellow: '\x1b[33m', green: '\x1b[32m', cyan: '\x1b[36m' };

export const DEFAULT_STATUSBAR = {
  widgets: [
    { key: 'model', isOn: true },
    { key: 'context', isOn: true },
    { key: 'fiveHour', isOn: true },
    { key: 'sevenDay', isOn: true },
    { key: 'cost', isOn: true },
    { key: 'lines', isOn: true },
    { key: 'cache', isOn: true },
    { key: 'branch', isOn: true },
    { key: 'todayCost', isOn: false },
    { key: 'blockCost', isOn: false },
    { key: 'burnRate', isOn: false },
    { key: 'blockProjection', isOn: false },
    { key: 'weekCost', isOn: false },
    { key: 'monthCost', isOn: false },
    { key: 'sessionName', isOn: false },
    { key: 'repo', isOn: false },
    { key: 'duration', isOn: false },
    { key: 'clock', isOn: false },
    { key: 'version', isOn: false },
    { key: 'text', isOn: true },
  ],
  separator: ' │ ',
  warnAt: 50,
  alertAt: 80,
  text: 'PgUp/PgDn défiler · Ctrl+End fin',
};


const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const thousands = (n) => (n >= 1_000_000 ? `${Math.round(n / 1_000_000)}M` : `${Math.round(n / 1000)}k`);

function leftUntil(resetsAt, nowMs) {
  const at = typeof resetsAt === 'number' ? resetsAt * (resetsAt < 1e12 ? 1000 : 1) : Date.parse(resetsAt ?? '');
  const left = Math.floor((at - nowMs) / 1000);
  if (!Number.isFinite(left) || left <= 0) return '';
  return `${Math.floor(left / 3600)}h${String(Math.floor((left % 3600) / 60)).padStart(2, '0')}`;
}

// The auto-compact window, read back from Claude Code's percentage and the tokens in context.
export function compactWindowOf(cw) {
  const u = cw?.current_usage;
  const used = u ? (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) : null;
  const size = num(cw?.context_window_size);
  const percent = num(cw?.used_percentage);
  let window = size;
  if (used && percent >= 10) {
    window = Math.round((used * 100) / percent / 50_000) * 50_000;
    if (size && window > size) window = size;
  }
  return { used, size, window, percent };
}

export const WIDGETS = {
  model: { label: 'Modèle et effort', render: (i) => { const m = (i.model?.display_name ?? '').replace(/ \(.*$/, ''); const e = i.effort?.level; return m ? `${C.cyan}${m}${e ? ` · ${e}` : ''}${C.reset}` : ''; } },
  context: { label: 'Contexte', render: (i, x) => {
    const { used, size, window, percent } = compactWindowOf(i.context_window);
    if (percent == null) return '';
    let tokens = used != null && size ? ` ${Math.floor(used / 1000)}k/${thousands(window)}` : '';
    if (tokens && window !== size) tokens += ' avant compact';
    return `ctx ${x.level(percent)}${Math.floor(percent)}%${C.reset}${C.dim}${tokens}${C.reset}`;
  } },
  fiveHour: { label: 'Limite 5 h', render: (i, x) => {
    const p = num(i.rate_limits?.five_hour?.used_percentage);
    if (p == null) return '';
    const left = leftUntil(i.rate_limits.five_hour.resets_at, x.now);
    return `5h ${x.level(p)}${Math.floor(p)}%${C.reset}${left ? `${C.dim} ↻${left}${C.reset}` : ''}`;
  } },
  sevenDay: { label: 'Limite 7 jours', render: (i, x) => { const p = num(i.rate_limits?.seven_day?.used_percentage); return p == null ? '' : `7d ${x.level(p)}${Math.floor(p)}%${C.reset}`; } },
  cost: { label: 'Coût de la session', render: (i) => { const c = num(i.cost?.total_cost_usd); return c == null ? '' : `$${c.toFixed(2)}`; } },
  lines: { label: 'Lignes ajoutées et retirées', render: (i) => { const a = i.cost?.total_lines_added; const r = i.cost?.total_lines_removed; return a == null && r == null ? '' : `${C.green}+${a ?? 0}${C.reset}/${C.red}-${r ?? 0}${C.reset}`; } },
  cache: { label: 'Cache', render: (i) => {
    const warm = i.prompt_cache?.warm;
    const hit = num(i.prompt_cache?.hit_ratio);
    if (warm === true) return `cache ${C.green}warm${C.reset}${hit != null ? `${C.dim} ${Math.floor(hit * 100)}%${C.reset}` : ''}`;
    return warm === false ? `cache ${C.yellow}cold${C.reset}` : '';
  } },
  branch: { label: 'Branche git', render: (i, x) => {
    const git = x.git(i.workspace?.current_dir ?? i.cwd);
    if (!git?.branch) return '';
    const mr = i.pr?.number;
    return `⎇ ${git.branch}${git.isDirty ? `${C.yellow}*${C.reset}` : ''}${mr ? `${C.dim} !${mr}${C.reset}` : ''}`;
  } },
  // ccusage's figures, from the cache Claudar refreshes: API-equivalent prices, all sessions.
  todayCost: { label: 'ccusage · coût du jour', render: (i, x) => (x.usage?.today ? `jour $${x.usage.today.cost.toFixed(2)}` : '') },
  blockCost: { label: 'ccusage · bloc de 5 h', render: (i, x) => {
    const b = x.usage?.block;
    if (!b) return '';
    const left = b.remainingMinutes != null ? `${C.dim} ↻${Math.floor(b.remainingMinutes / 60)}h${String(b.remainingMinutes % 60).padStart(2, '0')}${C.reset}` : '';
    return `bloc $${b.cost.toFixed(2)}${left}`;
  } },
  burnRate: { label: 'ccusage · rythme ($/h)', render: (i, x) => { const r = x.usage?.block?.costPerHour; return r == null ? '' : `🔥 ${r >= 30 ? C.red : r >= 15 ? C.yellow : C.green}$${r.toFixed(0)}/h${C.reset}`; } },
  blockProjection: { label: 'ccusage · projection du bloc', render: (i, x) => { const p = x.usage?.block?.projectedCost; return p == null ? '' : `${C.dim}→ $${p.toFixed(0)}${C.reset}`; } },
  weekCost: { label: 'ccusage · 7 jours', render: (i, x) => (x.usage?.week ? `7j $${x.usage.week.cost.toFixed(0)}` : '') },
  monthCost: { label: 'ccusage · mois', render: (i, x) => (x.usage?.month ? `mois $${x.usage.month.cost.toFixed(0)}` : '') },
  sessionName: { label: 'Nom de la session', render: (i) => (i.session_name ? `${C.dim}${i.session_name}${C.reset}` : '') },
  repo: { label: 'Repo', render: (i) => i.workspace?.repo?.name ?? '' },
  duration: { label: 'Durée de la session', render: (i) => { const ms = num(i.cost?.total_duration_ms); return ms == null ? '' : `${C.dim}⏱ ${Math.floor(ms / 3_600_000)}h${String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, '0')}${C.reset}`; } },
  clock: { label: 'Heure', render: (i, x) => { const d = new Date(x.now); return `${C.dim}${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}${C.reset}`; } },
  version: { label: 'Version de Claude Code', render: (i) => (i.version ? `${C.dim}v${i.version}${C.reset}` : '') },
  text: { label: 'Texte libre', render: (i, x) => (x.config.text ? `${C.dim}${x.config.text}${C.reset}` : '') },
};

// One click in the settings: which widgets, in which order. The rest keep their place, off.
export const PRESETS = {
  current: { label: 'Ta barre', keys: ['model', 'context', 'fiveHour', 'sevenDay', 'cost', 'lines', 'cache', 'branch', 'text'] },
  minimal: { label: 'Minimal', keys: ['model', 'context', 'fiveHour', 'branch'] },
  ccusage: { label: 'ccusage', keys: ['model', 'context', 'cost', 'todayCost', 'blockCost', 'burnRate', 'blockProjection', 'branch'] },
  all: { label: 'Tout', keys: null },
};
export function applyPreset(config, name) {
  const preset = PRESETS[name];
  if (!preset) return normalizeStatusbar(config);
  const base = normalizeStatusbar(config);
  if (!preset.keys) return { ...base, widgets: base.widgets.map((w) => ({ ...w, isOn: true })) };
  const chosen = preset.keys.map((key) => ({ key, isOn: true }));
  return normalizeStatusbar({ ...base, widgets: [...chosen, ...base.widgets.filter((w) => !preset.keys.includes(w.key)).map((w) => ({ ...w, isOn: false }))] });
}

export function normalizeStatusbar(saved) {
  const base = { ...DEFAULT_STATUSBAR, ...(saved && typeof saved === 'object' ? saved : {}) };
  const seen = new Set();
  const widgets = (Array.isArray(base.widgets) ? base.widgets : [])
    .filter((w) => WIDGETS[w?.key] && !seen.has(w.key) && seen.add(w.key))
    .map((w) => ({ key: w.key, isOn: w.isOn !== false }));
  // A widget added in a later version joins at the end, off.
  for (const w of DEFAULT_STATUSBAR.widgets) if (!seen.has(w.key)) widgets.push({ key: w.key, isOn: false });
  const clamp = (n, d) => (Number.isFinite(Number(n)) ? Math.min(100, Math.max(1, Number(n))) : d);
  return {
    widgets,
    separator: typeof base.separator === 'string' ? base.separator.slice(0, 8) : DEFAULT_STATUSBAR.separator,
    warnAt: clamp(base.warnAt, DEFAULT_STATUSBAR.warnAt),
    alertAt: clamp(base.alertAt, DEFAULT_STATUSBAR.alertAt),
    text: typeof base.text === 'string' ? base.text.slice(0, 120) : DEFAULT_STATUSBAR.text,
  };
}

function gitOf(dir) {
  if (!dir) return null;
  try {
    const branch = execFileSync('git', ['-C', dir, 'branch', '--show-current'], { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (!branch) return null;
    const status = execFileSync('git', ['-C', dir, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] });
    return { branch, isDirty: status.trim() !== '' };
  } catch {
    return null;
  }
}

export function renderStatusbar(input, saved, { now = Date.now(), git = gitOf, usage = null } = {}) {
  const config = normalizeStatusbar(saved);
  const level = (p) => (p >= config.alertAt ? C.red : p >= config.warnAt ? C.yellow : C.green);
  const ctx = { config, level, now, git, usage };
  const parts = config.widgets.filter((w) => w.isOn).map((w) => { try { return WIDGETS[w.key].render(input ?? {}, ctx); } catch { return ''; } }).filter(Boolean);
  return parts.join(`${C.dim}${config.separator}${C.reset}`);
}

