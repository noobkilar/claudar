import { api, el, skeleton } from './api.js';
import { uiButton, uiChip, uiSegmented } from './ui.js';
import { uiLocale } from './i18n.js';
import { FACET_KEYS, NONE, PRESET_KEYS, deltaOf, facetValue, groupBy, matchesFilters, presetRange, safeLink, sum, tokensOf } from './runnerstats.js';

const PAGE = 100;
const ERRORS = {
  runner_missing: 'Le runner n’est pas installé : lance install.sh.',
  runner_unreachable: 'Le runner ne répond pas.',
  runner_refused: 'Le runner refuse le jeton de Claudar.',
  runner_old: 'Ce runner est trop ancien pour cette page : relance install.sh.',
  runner_error: 'Le runner a répondu par une erreur.',
};
const PRESET_LABELS = { today: 'Aujourd’hui', 7: '7 jours', month: 'Ce mois', 30: '30 jours', all: 'Tout' };
const FACET_LABELS = { caller: 'Appelant', family: 'Type', purpose: 'Usage', repo: 'Dépôt', ref: 'MR', status: 'Statut', model: 'Modèle' };
const WINDOW_HINT = 'Points de la limite pris par les jobs du runner, estimés depuis la part de chaque job dans ce que le compte a consommé dans la fenêtre.';

// What the runner consumed, in Réglages: the usage ledger of its jobs, filtered and added up here.
export function runnerPanel() {
  const locale = uiLocale();
  const int = (n) => Math.round(n).toLocaleString(locale);
  const short = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString(locale, { maximumFractionDigits: 1 })} M` : n >= 1e3 ? `${Math.round(n / 1e3).toLocaleString(locale)} k` : int(n));
  const points = (n) => Number(n).toLocaleString(locale, { maximumFractionDigits: 2 });
  const share = (f) => `${(f * 100).toLocaleString(locale, { maximumSignificantDigits: 2 })} %`;
  const duration = (ms) => {
    const s = Math.round((ms || 0) / 1000);
    return s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
  };
  const when = (iso) => (iso ? new Date(iso).toLocaleString(locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  const none = (facet) => (facet === 'ref' ? 'non notée' : 'inconnu');

  const [since, until] = presetRange('month');
  const state = { since, until, filters: {}, tab: 'stats', limit: PAGE, entries: [], error: null, isLoading: true };
  const root = el('div', { class: 'ru-panel' });

  const valueOf = (facet, e) => facetValue(facet, e) ?? NONE;
  const labelOf = (facet, value) => (value === NONE ? none(facet) : value);
  const rowsOf = () => state.entries.filter((e) => matchesFilters(e, state.filters));

  async function load() {
    state.isLoading = true;
    state.error = null;
    draw();
    const res = await api.runnerEntries(state.since, state.until);
    state.isLoading = false;
    if (res.ok) state.entries = res.data.entries ?? [];
    else { state.entries = []; state.error = ERRORS[res.data?.code] ?? 'Le runner ne répond pas.'; }
    draw();
  }

  const setPeriod = (from, to) => { state.since = from; state.until = to; load(); };

  function periodBar() {
    const date = (name, label) => el('label', { class: 'ru-field' }, el('span', {}, label),
      el('input', { type: 'date', value: state[name], onchange: (e) => { state[name] = e.target.value; load(); } }));
    const current = PRESET_KEYS.find((k) => presetRange(k).join() === [state.since, state.until].join()) ?? null;
    return el('div', { class: 'ru-bar' }, date('since', 'Du'), date('until', 'Au'),
      uiSegmented({ label: 'Période', value: current, options: PRESET_KEYS.map((key) => ({ key, text: PRESET_LABELS[key] })), onPick: (key) => setPeriod(...presetRange(key)) }));
  }

  function facetBar() {
    const selects = FACET_KEYS.map((facet) => {
      const counts = new Map();
      for (const e of state.entries.filter((x) => matchesFilters(x, state.filters, facet))) counts.set(valueOf(facet, e), (counts.get(valueOf(facet, e)) ?? 0) + 1);
      const chosen = state.filters[facet];
      if (chosen && !counts.has(chosen)) counts.set(chosen, 0);
      const options = [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(b[0]));
      return el('label', { class: 'ru-field' }, el('span', {}, FACET_LABELS[facet]),
        el('select', { onchange: (e) => { if (e.target.value) state.filters[facet] = e.target.value; else delete state.filters[facet]; state.limit = PAGE; draw(); } },
          el('option', { value: '' }, 'Tous'),
          ...options.map(([value, n]) => el('option', { value, selected: value === chosen ? true : null }, `${labelOf(facet, value)} (${n})`))));
    });
    const reset = Object.keys(state.filters).length ? uiButton('Effacer les filtres', { size: 'sm', onclick: () => { state.filters = {}; draw(); } }) : '';
    return el('div', { class: 'ru-bar' }, ...selects, reset);
  }

  const tile = (label, value, detail = '', title = null) => el('div', { class: 'ru-tile', title }, el('div', { class: 'muted' }, label), el('div', { class: 'ru-value' }, value), el('div', { class: 'muted ru-detail' }, detail));

  function windowTile(label, key, limitKey, total, rows) {
    const last = [...rows].reverse().find((r) => r.limits?.[limitKey]);
    const window = last?.limits[limitKey];
    const detail = total.measured && window ? `${total.measured} job(s) mesuré(s) · compte entier : ${window.end} % à ${when(last.at)}, remise à ${when(window.resetsAt)}` : 'pas encore mesuré';
    return tile(label, total.measured ? `+${points(total[key])} pt` : '—', detail, WINDOW_HINT);
  }

  function breakdown(title, facet, rows, total, { byKey = false } = {}) {
    const groups = groupBy(rows, (e) => (facet === 'day' ? String(e.at ?? '').slice(0, 10) : valueOf(facet, e)));
    groups.sort(byKey ? (a, b) => b.key.localeCompare(a.key) : (a, b) => b.tokens - a.tokens);
    const max = Math.max(1, ...groups.map((g) => g.tokens));
    const pick = (g) => () => {
      if (facet === 'day') return setPeriod(g.key, g.key);
      state.filters[facet] = g.key;
      draw();
    };
    return el('section', { class: 'ru-group' }, el('h5', {}, title),
      el('div', { class: 'ru-scroll' }, el('table', { class: 'ru-table' },
        el('thead', {}, el('tr', {}, el('th', {}), el('th', {}), el('th', { class: 'num' }, 'Jobs'), el('th', { class: 'num' }, 'Tokens'), el('th', { class: 'num', title: WINDOW_HINT }, 'Sem.'), el('th', { class: 'num' }, 'Part'))),
        el('tbody', {}, ...groups.map((g) => {
          const url = facet === 'ref' ? safeLink(g.rows.find((e) => safeLink(e.refUrl))?.refUrl) : null;
          const label = facet === 'day' ? g.key : labelOf(facet, g.key);
          return el('tr', { class: 'ru-pick', onclick: pick(g) },
            el('td', {}, url ? el('a', { href: url, target: '_blank', rel: 'noopener', onclick: (e) => e.stopPropagation() }, label) : label),
            el('td', { class: 'ru-barcell' }, el('div', { class: 'ru-meter' }, el('span', { style: `width:${(100 * g.tokens / max).toFixed(1)}%` }))),
            el('td', { class: 'num' }, int(g.jobs), g.failed ? uiChip(String(g.failed), { tone: 'danger' }) : ''),
            el('td', { class: 'num' }, short(g.tokens)),
            el('td', { class: 'num' }, g.measured ? `+${points(g.week)} pt` : '—'),
            el('td', { class: 'num' }, `${total.tokens ? Math.round(100 * g.tokens / total.tokens) : 0} %`));
        })))));
  }

  const windowShare = (w) => {
    if (!w || w.start === null || w.start === undefined) return '—';
    const reading = w.start === w.end ? `${w.end} %` : `${w.start} → ${w.end} %`;
    if (typeof w.jobShare !== 'number') return el('span', { title: `Compte entier pendant le job : ${reading}` }, `+${points(deltaOf(w))} pt`);
    return el('span', { title: `Part du job dans ce que le compte a consommé dans la fenêtre, ≈ ${points(w.jobPoints)} pt de la limite. Compte entier à ce moment : ${reading}.` }, share(w.jobShare));
  };

  function jobsTable(rows) {
    const shown = [...rows].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, state.limit);
    const head = ['Quand', 'Appelant', 'Usage', 'MR', 'Modèle', 'Statut'].map((h) => el('th', {}, h));
    const nums = [['Tours'], ['Durée'], ['Tokens'], ['5 h', WINDOW_HINT], ['Sem.', WINDOW_HINT]].map(([h, title]) => el('th', { class: 'num', title }, h));
    const body = shown.map((e) => el('tr', {},
      el('td', {}, new Date(e.at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })),
      el('td', {}, e.caller ?? '—'),
      el('td', {}, el('code', {}, e.purpose || '—')),
      el('td', {}, e.ref ? (safeLink(e.refUrl) ? el('a', { href: safeLink(e.refUrl), target: '_blank', rel: 'noopener' }, e.ref) : e.ref) : '—'),
      el('td', {}, (e.models ?? []).join(', ') || '—'),
      el('td', {}, uiChip(e.status ?? '?', { tone: e.status === 'done' ? 'neutral' : 'danger' })),
      el('td', { class: 'num' }, e.turns ?? '—'),
      el('td', { class: 'num' }, duration(e.durationMs)),
      el('td', { class: 'num', title: `${int(e.cacheReadTokens || 0)} lus du cache · ${int(e.cacheWriteTokens || 0)} écrits · ${int(e.outputTokens || 0)} en sortie` }, short(tokensOf(e))),
      el('td', { class: 'num' }, windowShare(e.limits?.fiveHour)),
      el('td', { class: 'num' }, windowShare(e.limits?.sevenDay))));
    const more = rows.length > shown.length ? uiButton(`Afficher ${Math.min(PAGE, rows.length - shown.length)} de plus`, { size: 'sm', onclick: () => { state.limit += PAGE; draw(); } }) : '';
    return el('section', { class: 'ru-group' }, el('div', { class: 'ru-scroll' }, el('table', { class: 'ru-table' }, el('thead', {}, el('tr', {}, ...head, ...nums)), el('tbody', {}, ...body))), more);
  }

  function statsView(rows) {
    const total = sum(rows);
    return [
      el('div', { class: 'ru-tiles' },
        tile('Jobs', int(total.jobs), total.failed ? `${total.failed} en échec` : ''),
        tile('Tokens', short(total.tokens), `${short(total.cacheRead)} lus du cache · ${short(total.cacheWrite)} écrits · ${short(total.out)} en sortie`),
        windowTile('Fenêtre de 5 h', 'five', 'fiveHour', total, state.entries),
        windowTile('Semaine', 'week', 'sevenDay', total, state.entries),
        tile('Temps de run', duration(total.ms), `${int(total.turns)} tours`)),
      el('p', { class: 'muted' }, 'Clique une ligne pour filtrer dessus. Les filtres valent pour les deux onglets.'),
      breakdown('Par jour', 'day', rows, total, { byKey: true }),
      el('div', { class: 'ru-grid' },
        breakdown('Par MR', 'ref', rows, total), breakdown('Par usage', 'purpose', rows, total), breakdown('Par dépôt', 'repo', rows, total),
        breakdown('Par appelant', 'caller', rows, total), breakdown('Par modèle', 'model', rows, total)),
    ];
  }

  function draw() {
    const rows = rowsOf();
    const tabs = uiSegmented({ label: 'Vue', isTabs: true, value: state.tab, options: [{ key: 'stats', text: 'Stats' }, { key: 'jobs', text: `Jobs (${int(rows.length)})` }], onPick: (key) => { state.tab = key; draw(); } });
    let body;
    if (state.isLoading) body = skeleton({ kind: 'cards', count: 3, label: 'Lecture du runner' });
    else if (state.error) body = el('p', { class: 'ru-error', role: 'alert' }, state.error);
    else if (!rows.length) body = el('p', { class: 'muted' }, 'Aucun job sur cette période avec ces filtres.');
    else body = state.tab === 'jobs' ? jobsTable(rows) : statsView(rows);
    root.replaceChildren(
      el('p', { class: 'muted' }, 'Chaque job que le runner de Claudar a lancé, lu dans son journal d’usage. Sur un abonnement, un job ne se paie pas : il prend du quota, mesuré en tokens et en points des fenêtres de 5 h et de la semaine.'),
      periodBar(), facetBar(), tabs, ...[body].flat());
  }

  draw();
  load();
  return root;
}
