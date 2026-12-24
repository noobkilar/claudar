// A read that never answers would hold one of the browser's few connections to Claudar for good.
const READ_TIMEOUT_MS = 60_000;

// Every call carries the secret; the server also checks Origin and Host.
export async function call(method, path, body, { signal = method === 'GET' ? AbortSignal.timeout(READ_TIMEOUT_MS) : undefined } = {}) {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', 'x-claudar-secret': window.CLAUDAR_SECRET },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  let data = null;
  if (res.status !== 204) {
    try {
      data = await res.json();
    } catch {}
  }
  return { ok: res.ok, status: res.status, data };
}

export const api = {
  state: () => call('GET', '/state'),
  secrets: () => call('GET', '/secrets'),
  updates: () => call('GET', '/updates'),
  updatesRun: () => call('POST', '/updates/run'),
  updatesLog: (after) => call('GET', `/updates/log?after=${after}`),
  updatesScript: () => call('GET', '/updates/script'),
  selfUpdate: (isCheck = false) => call('GET', `/claudar/update${isCheck ? '?check=1' : ''}`),
  selfUpdateRun: () => call('POST', '/claudar/update/run'),
  selfUpdateLog: (after) => call('GET', `/claudar/update/log?after=${after}`),
  sessionBuilds: () => call('GET', '/sessions/builds'),
  secretAnswer: (id, value) => call('POST', '/secrets/answer', { id, value }),
  secretCancel: (id) => call('POST', '/secrets/cancel', { id }),
  profile: () => call('GET', '/profile'),
  profileSave: (values) => call('POST', '/profile', { values }),
  profileRestart: () => call('POST', '/profile/restart'),
  journalSettings: () => call('GET', '/journal/api/settings'),
  journalSave: (patch) => call('POST', '/journal/api/settings', patch),
  journalCalendars: () => call('POST', '/journal/calendars', {}),
  boards: () => call('GET', '/boards'),
  boardsAdd: (url) => call('POST', '/boards/add', { url }),
  fsPick: (start) => call('POST', '/fs/pick', { start }),
  spaceCreate: (label, dir) => call('POST', '/spaces/create', { label, dir }),
  spaceRename: (id, label) => call('POST', '/spaces/rename', { id, label }),
  spaceDelete: (id) => call('POST', '/spaces/delete', { id }),
  spaceMoveSession: (sessionId, space) => call('POST', '/spaces/move-session', { sessionId, space }),
  boardsRename: (id, title) => call('POST', '/boards/rename', { id, title }),
  boardsRemove: (id) => call('POST', '/boards/remove', { id }),
  boardsMove: (id, toIndex) => call('POST', '/boards/move', { id, toIndex }),
  explain: (body) => call('POST', '/explain', body),
  translate: (text, lang) => call('POST', '/translate', { text, lang }),
  translateAll: (texts, lang) => call('POST', '/translate', { texts, lang }),
  perf: (body) => call('POST', '/perf', body),
  session: (sessionId, signal) => call('GET', `/session?sessionId=${encodeURIComponent(sessionId)}`, undefined, { signal }),
  previousSession: (sessionId) => call('GET', `/session/previous?sessionId=${encodeURIComponent(sessionId)}`),
  pastSession: (sessionId) => call('GET', `/session/transcript?sessionId=${encodeURIComponent(sessionId)}`),
  select: (sessionId, focus = true) => call('POST', '/select', { sessionId, focus }),
  prompt: (pane, text, extra = {}) => call('POST', '/prompt', { pane, text, ...extra }),
  outboxTake: (sessionId, id) => call('POST', '/outbox/take', { sessionId, id }),
  outboxForce: (sessionId, id) => call('POST', '/outbox/force', { sessionId, id }),
  interrupt: (pane) => call('POST', '/interrupt', { pane }),
  answer: (body) => call('POST', '/answer', body),
  blocked: (pane) => call('GET', `/blocked?pane=${encodeURIComponent(pane)}`),
  screen: (sessionId) => call('GET', `/screen?sessionId=${encodeURIComponent(sessionId)}`),
  draft: (sessionId, action, draft) => call('POST', '/draft', { sessionId, action, draft }),
  keys: (sessionId, keys, text) => call('POST', '/keys', { sessionId, keys, text }),
  controls: (sessionId) => call('GET', `/controls?sessionId=${encodeURIComponent(sessionId)}`),
  setControls: (patch) => call('POST', '/controls', patch),
  screenshot: ({ isRegion = false } = {}) => call('POST', '/screenshot', { isRegion }),
  dictationStatus: ({ language = '', fallback = '' } = {}) => call('GET', `/dictation?language=${encodeURIComponent(language)}&fallback=${encodeURIComponent(fallback)}`),
  dictationStart: (body = {}) => call('POST', '/dictation/start', body),
  dictationTrust: () => call('POST', '/dictation/trust', {}),
  dictationPeek: () => call('POST', '/dictation/peek', {}),
  dictationStop: () => call('POST', '/dictation/stop', {}),
  statusbar: () => call('GET', '/statusbar'),
  saveStatusbar: (config, target = 'terminal') => call('POST', '/statusbar', { config, target }),
  presetStatusbar: (preset, target = 'terminal') => call('POST', '/statusbar', { preset, target }),
  resetPageStatusbar: () => call('POST', '/statusbar/reset-page'),
  previewStatusbar: (sessionId, config) => call('POST', '/statusbar/preview', { sessionId, config }),
  useStatusbar: (isOn) => call('POST', '/statusbar/use', { isOn }),
  autocompact: () => call('GET', '/autocompact'),
  configureAutocompact: (patch) => call('POST', '/autocompact', patch),
  compactNow: (sessionId) => call('POST', '/autocompact/now', { sessionId }),
  orchestrator: () => call('GET', '/orchestrator'),
  startOrchestrator: (fields) => call('POST', '/orchestrator/start', fields),
  focusOrchestratorPane: (pane) => call('POST', '/orchestrator/focus', { pane }),
  trustDialog: (pane) => call('GET', `/held/trust?pane=${encodeURIComponent(pane)}`),
  trustHeld: (pane, path) => call('POST', '/held/trust', { pane, path }),
  focusHeld: (pane) => call('POST', '/held/focus', { pane }),
  closeSession: (sessionId) => call('POST', '/session/close', { sessionId }),
  tests: (sessionId) => call('GET', `/tests?sessionId=${encodeURIComponent(sessionId)}`),
  scripts: (sessionId) => call('GET', `/scripts?sessionId=${encodeURIComponent(sessionId)}`),
  subagents: (sessionId) => call('GET', `/subagents?sessionId=${encodeURIComponent(sessionId)}`),
  scriptsHistory: (sessionId) => call('GET', `/scripts/history?sessionId=${encodeURIComponent(sessionId)}`),
  scriptOne: (sessionId, id) => call('GET', `/scripts/one?sessionId=${encodeURIComponent(sessionId)}&id=${encodeURIComponent(id)}`),
  tasksHistory: (sessionId) => call('GET', `/tasks/history?sessionId=${encodeURIComponent(sessionId)}`),
  testsOutput: (sessionId, task, from) => call('GET', `/tests/output?sessionId=${encodeURIComponent(sessionId)}&task=${encodeURIComponent(task)}&from=${from}`),
  closeAfterCheck: (sessionId, { isCancel = false } = {}) => call('POST', '/session/close-after-check', { sessionId, cancel: isCancel }),
  resolveProposal: (id, action, text) => call('POST', '/proposals/resolve', { id, action, text }),
  commands: (sessionId) => call('GET', `/commands?sessionId=${encodeURIComponent(sessionId)}`),
  suggestion: (pane) => call('GET', `/suggestion?pane=${encodeURIComponent(pane)}`),
  modStatus: (pane) => call('GET', `/modstatus?pane=${encodeURIComponent(pane)}`),
  claudeVersion: (pane) => call('GET', `/claude-version?pane=${encodeURIComponent(pane)}`),
  remote: (pane, on) => call('POST', '/remote', { pane, on }),
  keepAlive: (sessionId, on) => call('POST', '/keepalive', { sessionId, on }),
  layout: (layout) => call('POST', '/layout', { layout }),
  statusLine: (sessionId) => call('GET', `/statusline?sessionId=${encodeURIComponent(sessionId)}`),
  display: (display) => call('POST', '/display', { display }),
  appearance: (variant, language) => call('POST', '/appearance', { variant, language }),
  theme: (theme) => call('POST', '/theme', { theme }),
  image: (type, data) => call('POST', '/image', { type, data }),
  file: (name, data) => call('POST', '/file', { name, data }),
  subagentOfCall: (sessionId, toolUseId) => call('GET', `/subagent?sessionId=${encodeURIComponent(sessionId)}&toolUseId=${encodeURIComponent(toolUseId)}`),
  tickets: (isAll = false) => call('GET', isAll ? '/tickets?all=1' : '/tickets'),
  rule: (path) => call('GET', `/rule?path=${encodeURIComponent(path)}`),
  subagent: (sessionId, agentId) => call('GET', `/subagent?sessionId=${encodeURIComponent(sessionId)}&agentId=${encodeURIComponent(agentId)}`),
  runnerEntries: (since, until) => call('GET', `/runner/entries?since=${encodeURIComponent(since ?? '')}&until=${encodeURIComponent(until ?? '')}`),
  recent: () => call('GET', '/recent'),
  repos: () => call('GET', '/repos'),
  resume: (sessionId, isOrchestrator = false, replaceLive = false) => call('POST', '/resume', { sessionId, ...(isOrchestrator && { isOrchestrator }), ...(replaceLive && { replaceLive }) }),
  relaunch: (sessionId) => call('POST', '/session/relaunch', { sessionId }),
  start: (body) => call('POST', '/start', body),
  startTicket: (id, { isOrchestrator = false, title = '', space = '' } = {}) => call('POST', '/start/ticket', { id, ...(isOrchestrator && { isOrchestrator }), ...(title && { title }), ...(space && { space }) }),
  backlog: () => call('GET', '/backlog'),
  addTask: (fields) => call('POST', '/backlog', fields),
  updateTask: (id, fields) => call('POST', '/backlog/update', { id, ...fields }),
  deleteTask: (id) => call('POST', '/backlog/delete', { id }),
  limits: () => call('GET', '/limits'),
  reports: () => call('GET', '/reports'),
  addonCatalog: () => call('GET', '/addons/catalog'),
  addonSwitch: (id, isOn) => call('POST', '/addons/switch', { id, isOn }),
  addonSettings: (id) => call('GET', `/addons/settings?id=${encodeURIComponent(id)}`),
  saveAddonSettings: (id, values) => call('POST', '/addons/settings', { id, values }),
  marketplace: (isForced) => call('GET', `/marketplace${isForced ? '?refresh=1' : ''}`),
  marketCatalogAdd: (url) => call('POST', '/marketplace/catalogs', { url }),
  marketCatalogRemove: (url) => call('POST', '/marketplace/catalogs/remove', { url }),
  marketPreview: (catalog, id) => call('POST', '/marketplace/preview', { catalog, id }),
  marketInstall: (token) => call('POST', '/marketplace/install', { token }),
  marketRemove: (id) => call('POST', '/marketplace/remove', { id }),
  report: (r) => call('POST', '/reports', r),
};

export function connect(handlers) {
  let source = null;
  let retry = 1000;
  const open = () => {
    source = new EventSource(`/events?secret=${encodeURIComponent(window.CLAUDAR_SECRET)}`);
    source.onopen = () => {
      retry = 1000;
      handlers.open?.();
    };
    for (const name of ['rows', 'entries', 'reading', 'blocked', 'limits', 'notify', 'outbox', 'outbox-sent', 'build', 'proposals', 'secrets', 'updates', 'explained', 'boards', 'addons', 'addon', 'backlog', 'relaunched']) {
      source.addEventListener(name, (e) => {
        try {
          handlers[name]?.(JSON.parse(e.data));
        } catch (err) {
          console.error(name, err);
        }
      });
    }
    source.onerror = () => {
      handlers.lost?.();
      source.close();
      setTimeout(open, retry);
      retry = Math.min(retry * 2, 10_000);
    };
  };
  open();
}

// One place for state every region reads; regions re-render from it.
export const S = {
  rows: { attended: [], unattended: [], total: { weighted: 0, unattendedWeighted: 0 }, herdrUp: true },
  isRowsRead: false,
  selected: null,
  session: null,
  previous: null,
  blocked: {},
  limits: null,
  addons: new Set(['stats']),
  layout: null,
  display: {},
  theme: null,
  pending: {},
  outbox: {},
  view: 'sessions',
  recent: null,
  recentQuery: '',
  hideRepetitive: true,
  connected: false,
  orchestrator: null,
};

export const allRows = () => [...S.rows.attended, ...S.rows.unattended];
export const selectedRow = () => allRows().find((r) => r.sessionId === S.selected) ?? null;

// A field the developer types a name or a sentence in: the browser's address and contact autofill has no business there.
const FREE_TEXT_TYPES = [undefined, 'text', 'search', 'url'];
const isFreeText = (tag, type) => tag === 'textarea' || (tag === 'input' && FREE_TEXT_TYPES.includes(type));

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  if (isFreeText(tag, attrs.type) && !('autocomplete' in attrs)) {
    // `off` is ignored by Chrome's contact autofill and by password managers; an unknown token is not.
    // A generic field name is what an autofill matches on: each field gets one of its own.
    if (!('name' in attrs)) node.setAttribute('name', `cl-${Math.random().toString(36).slice(2, 10)}`);
    node.setAttribute('autocomplete', 'nope');
    for (const hint of ['data-1p-ignore', 'data-bwignore', 'data-np-ignore', 'data-lpignore']) node.setAttribute(hint, hint === 'data-lpignore' ? 'true' : '');
    node.setAttribute('data-form-type', 'other');
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.append(c instanceof Node ? c : String(c));
  return node;
}

export function toast(text) {
  const t = el('div', { class: 'ui-toast', role: 'status', popover: 'manual' }, text);
  document.body.append(t);
  // The top layer is the only way above a modal dialog: no z-index reaches it.
  t.showPopover?.();
  setTimeout(() => t.remove(), 4000);
}

// A placeholder shaped like what is loading: shimmering rows, lines or cards, never a bare
// « Chargement… ». The label is for screen readers.
export function skeleton({ kind = 'rows', count = 3, label = 'Chargement' } = {}) {
  const bar = (w) => el('span', { class: 'skel-bar', style: `width:${w}%` });
  const item = (i) => {
    if (kind === 'lines') return bar([92, 78, 85, 64, 70][i % 5]);
    if (kind === 'cards') return el('span', { class: 'skel-card' }, bar(38), bar(70));
    return el('span', { class: 'skel-row' }, el('span', { class: 'skel-dot' }), el('span', { class: 'skel-text' }, bar([62, 48, 70, 55][i % 4]), bar([35, 42, 28, 38][i % 4])));
  };
  return el('div', { class: `skel skel-${kind}`, role: 'status', 'aria-busy': 'true', 'aria-label': label }, ...Array.from({ length: count }, (_, i) => item(i)));
}

// `layout.off` follows the server's catalog and is never saved.
export const isAddonOn = (key) => !S.layout?.off?.[key];
