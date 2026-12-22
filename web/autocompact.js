import { rangeFillOf } from './format.js';
import { api, el, allRows, S, skeleton } from './api.js';
import { uiButton, uiSegmented, uiCard, uiEmpty } from './ui.js';

// The autocompact section of the settings window: every knob, and every session with its context.
const CLAUDE_COMPACT_MARGIN = 33_000;
const IDLE_CHOICES = [[0, 'Fin du tour'], [60_000, '1 min'], [120_000, '2 min'], [300_000, '5 min'], [600_000, '10 min']];
const kTokens = (n) => `${Math.round(n / 1000)}k`;
const windowText = (n) => (n >= 1_000_000 ? `${n / 1_000_000}M` : kTokens(n));
const COLD_TTL_CHOICES = [[3_600_000, '1 h'], [300_000, '5 min']];

export function autocompactPanel() {
  const root = el('div', { class: 'ac-panel' }, skeleton({ kind: 'cards', count: 3, label: 'Chargement des réglages' }));
  const refresh = async () => {
    const res = await api.autocompact();
    if (!res.ok) return root.replaceChildren(el('p', { class: 'muted' }, 'Claudar ne répond pas.'));
    root.replaceChildren(...render(res.data, refresh));
  };
  refresh();
  // The contexts arrive with the limits, after the window may already be open: refresh while it is.
  const timer = setInterval(() => (root.isConnected ? refresh() : clearInterval(timer)), 10_000);
  setTimeout(() => root.isConnected && refresh(), 2500);
  return root;
}

function render(c, refresh) {
  const apply = async (patch) => { const res = await api.configureAutocompact(patch); if (res.ok) refresh(); };
  const contexts = S.limits?.contextBySession ?? {};
  const compactsAt = c.window - CLAUDE_COMPACT_MARGIN;
  const value = el('strong', { class: 'ac-value' }, `${kTokens(c.thresholdTokens)} tokens`);
  const slider = el('input', { type: 'range', min: '150', max: '900', step: '25', value: String(c.thresholdTokens / 1000), 'aria-label': 'Seuil en milliers de tokens',
    oninput: (e) => { value.textContent = `${e.target.value}k tokens`; work.textContent = baseText(Number(e.target.value) * 1000); },
    onchange: (e) => apply({ thresholdTokens: Number(e.target.value) * 1000 }) });
  slider.style.setProperty('--fill', rangeFillOf(slider));
  const baseText = (t) => (c.baseTokens == null
    ? 'Les instructions chargées au départ seront mesurées dès qu’une session aura répondu.'
    : `Environ ${kTokens(Math.max(0, t - c.baseTokens))} de travail après les ${kTokens(c.baseTokens)} d'instructions qu'une session charge au départ.`);
  const work = el('p', { class: 'muted ac-help' }, baseText(c.thresholdTokens));
  const rows = allRows().filter((r) => r.sessionId && !r.unattended);
  return [
    el('p', { class: 'muted settings-lead' }, 'Avant de compacter, la session écrit une note de reprise dans son projet, sous ', el('code', {}, '.claudar/handoffs/'), ' (git l’ignore partout ; ', el('code', {}, c.dir), ' sans dossier connu), puis /compact garde le chemin de la note et la consigne de la relire.'),
    el('p', { class: 'muted settings-lead' }, `C’est Claudar qui décide pour les sessions qu’il lance ou reprend : elles ont une fenêtre de ${windowText(c.window)}, et Claude Code ne compacte plus de lui-même qu’en dernier recours, vers ${kTokens(compactsAt)}. Les autres, ouvertes à la main ou relancées hors de Claudar, ne sont jamais compactées d’office : « Compacter maintenant » reste disponible.`),
    uiCard(el('label', { class: 'ac-switch' }, el('input', { type: 'checkbox', checked: c.isOn || null, onchange: (e) => apply({ isOn: e.target.checked }) }), el('span', {}, 'Actif pour les sessions lancées par Claudar')), { class: 'ac-card' }),
    uiCard([el('label', { class: 'ac-switch' }, el('input', { type: 'checkbox', checked: c.isHealingOutside !== false || null, onchange: (e) => apply({ isHealingOutside: e.target.checked }) }), el('span', {}, 'Rouvrir seule dans Claudar une session qui retombe hors de Claudar')), el('p', { class: 'muted ac-help' }, 'Le terminal ne rouvre une session qu’avec « claude --resume » : sans la marque de Claudar, ni autocompact ni rules. Une session que Claudar avait lancée et qui revient ainsi, au repos depuis une minute, est fermée puis reprise par Claudar, là où elle en était.')], { class: 'ac-card' }),
    uiCard([el('div', { class: 'ac-line' }, el('span', {}, 'Seuil'), value), slider, el('div', { class: 'ac-scale' }, el('span', {}, '150k'), el('span', { title: 'Claude Code ne compacte de lui-même qu’à ce seuil, pour les sessions lancées ou reprises par Claudar' }, `Claude Code : ${kTokens(compactsAt)}`), el('span', {}, '900k')), work], { class: 'ac-card' }),
    uiCard([el('div', { class: 'ac-line' }, el('span', {}, 'Quand'),
        uiSegmented({ value: c.idleMs, options: IDLE_CHOICES.map(([key, text]) => ({ key, text })), onPick: (idleMs) => apply({ idleMs }) })), el('p', { class: 'muted ac-help' }, 'Pendant un tour, dès le seuil passé : la session écrit sa note, s’arrête, est compactée, puis reprend son travail. Au repos, « Fin du tour » : dès que Claude a fini. Son icône de statut passe à « compacte » pendant la note et le /compact, et ce que tu envoies attend la fin. Jamais si ta zone de saisie contient un brouillon, ni sur une session lancée par un script.')], { class: 'ac-card' }),
    gainCard(c, apply),
    coldCard(c, apply),
    uiCard([el('div', { class: 'ac-line' }, el('span', {}, 'Sessions'), el('span', { class: 'muted' }, `${rows.length}`)), rows.length ? el('ul', { class: 'ac-sessions' }, ...rows.map((r) => sessionRow(r, c, contexts[r.sessionId], apply, refresh))) : uiEmpty('Aucune session ouverte.')], { class: 'ac-card' }),
  ];
}

// A compaction costs two turns and leaves the session's base plus a summary: below a minimum gain it
// is not worth asking, whatever the threshold says.
function gainCard(c, apply) {
  const gain = c.minGainTokens ?? 50_000;
  const value = el('strong', { class: 'ac-value' }, `${kTokens(gain)} tokens`);
  const slider = el('input', { type: 'range', min: '10', max: '400', step: '10', value: String(gain / 1000), 'aria-label': 'Gain minimum en milliers de tokens',
    oninput: (e) => { value.textContent = `${e.target.value}k tokens`; e.target.style.setProperty('--fill', rangeFillOf(e.target)); },
    onchange: (e) => apply({ minGainTokens: Number(e.target.value) * 1000 }) });
  slider.style.setProperty('--fill', rangeFillOf(slider));
  return uiCard([el('div', { class: 'ac-line' }, el('span', {}, 'Gain minimum'), value), slider, el('div', { class: 'ac-scale' }, el('span', {}, '10k'), el('span', {}, '400k')), el('p', { class: 'muted ac-help' }, 'Une compaction ne descend jamais sous la base de la session (le contexte de sa première requête, dans Stats) plus le résumé, ou sous ce que la dernière compaction a laissé. Claudar ne compacte, au seuil comme au cache froid, que si elle libère au moins ce gain. « Compacter maintenant » passe outre.')], { class: 'ac-card' });
}

// Cold cache: compact before a message reaches a session whose prompt cache has expired.
function coldCard(c, apply) {
  const cold = c.cold;
  const value = el('strong', { class: 'ac-value' }, `${kTokens(cold.thresholdTokens)} tokens`);
  const slider = el('input', { type: 'range', min: '120', max: '600', step: '10', value: String(cold.thresholdTokens / 1000), disabled: !cold.isOn || null, 'aria-label': 'Seuil du cache froid en milliers de tokens',
    oninput: (e) => { value.textContent = `${e.target.value}k tokens`; e.target.style.setProperty('--fill', rangeFillOf(e.target)); },
    onchange: (e) => apply({ cold: { thresholdTokens: Number(e.target.value) * 1000 } }) });
  slider.style.setProperty('--fill', rangeFillOf(slider));
  return uiCard([el('label', { class: 'ac-switch' }, el('input', { type: 'checkbox', checked: cold.isOn || null, onchange: (e) => apply({ cold: { isOn: e.target.checked } }) }), el('span', {}, 'Compacter avant d’écrire à une session au cache froid')), el('div', { class: 'ac-line' }, el('span', {}, 'À partir de'), value), slider, el('div', { class: 'ac-line' }, el('span', {}, 'Froid après'),
      uiSegmented({ value: cold.ttlMs, disabled: !cold.isOn || null, options: COLD_TTL_CHOICES.map(([key, text]) => ({ key, text })), onPick: (ttlMs) => apply({ cold: { ttlMs } }) })), el('p', { class: 'muted ac-help' }, `Passé ce délai sans activité, le cache de Claude a expiré : ton prochain message relit et réécrit tout le contexte, au prix fort. Au-delà du seuil, et si la compaction libère au moins le gain minimum, Claudar fait d’abord écrire la note puis /compact, et ton message part après. Ce coût-là est payé une fois, et les tours suivants lisent un petit contexte. Tes sessions utilisent le cache d’une heure.`)], { class: 'ac-card' });
}

function sessionRow(r, c, ctx, apply, refresh) {
  const isOutside = Boolean(c.outside?.includes(r.sessionId));
  const isOn = c.isOn && !isOutside && c.sessions?.[r.sessionId] !== false;
  const phase = c.phases?.[r.sessionId];
  const used = ctx?.used ?? null;
  const share = used != null ? Math.min(100, (used / c.thresholdTokens) * 100) : 0;
  const state = phase?.step === 'note' ? 'note demandée' : phase?.step === 'compacted' ? 'compactée' : isOutside ? 'hors Claudar : pas d’autocompact' : used != null ? `${kTokens(used)} / ${kTokens(c.thresholdTokens)}` : 'contexte inconnu';
  const now = uiButton('Compacter maintenant', { size: 'sm', disabled: phase ? true : null, onclick: async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    const res = await api.compactNow(r.sessionId);
    if (!res.ok) button.disabled = false;
    if (!res.ok) button.textContent = res.data?.code === 'draft' || res.data?.code === 'terminal_draft' ? 'Brouillon en cours' : res.data?.code === 'in_progress' ? 'Déjà en cours' : res.data?.code === 'not_at_rest' ? 'Attend ta réponse' : 'Impossible';
    else refresh();
  } });
  return el('li', { class: 'ac-session' },
    el('input', { type: 'checkbox', checked: isOn || null, disabled: !c.isOn || isOutside || null, 'aria-label': `Autocompact pour ${r.label || r.title}`, onchange: (e) => apply({ sessions: { [r.sessionId]: e.target.checked } }) }),
    el('div', { class: 'ac-session-main' },
      el('span', { class: 'ac-session-title' }, r.label || r.title),
      el('div', { class: 'ac-meter', title: state }, el('span', { style: `width:${share}%`, class: share >= 100 ? 'is-over' : '' })),
      el('small', { class: 'muted' }, state)),
    now);
}
