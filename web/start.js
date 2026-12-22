import { S, el, api, toast } from './api.js';
import { decodeStartParam, startFlowOf, webProfile } from './format.js';
import { recallUi, keepUiWhileOpen } from './uistate.js';
import { openRecent, openTicketPicker, spaceWhere } from './menu.js';
import { openBacklog } from './backlogview.js';
import { orchestratorCheck } from './orchestrator.js';
import { uiButton } from './ui.js';


// A backlog item or the ＋ button pre-fills this form; nothing starts until "Démarrer" is clicked.
export async function openStart(prefill = {}) {
  const dialog = document.getElementById('start-dialog');
  // The session opens in the folder of its space, or in the projects folder; a repo only comes from a backlog task or a link.
  const repo = { value: prefill.repo ?? '' };
  const hint = el('p', { class: 'muted' }, 'Il fait passer la demande par les quatre étapes et ouvre ses sessions seul.');
  const title = el('input', { name: 'title', class: 'ui-field', 'aria-label': 'Nom de la session', placeholder: 'Nom de la session (optionnel)', value: prefill.title ?? '' });
  const prompt = el('textarea', { name: 'prompt' });
  const showKind = (isOrchestrator) => {
    hint.hidden = !isOrchestrator;
    prompt.placeholder = isOrchestrator ? 'La demande (optionnel)' : 'Le premier prompt (colle-le ici)';
  };
  const where = el('div', {});
  // An orchestrator opens in no space's folder, and a repo overrides it.
  const showWhere = (isOrchestrator) => where.replaceChildren(spaceWhere({ ...(isOrchestrator ? {} : prefill), ...(repo.value && { spaceDir: repo.value }) }));
  const check = orchestratorCheck({ checked: prefill.isOrchestrator === true, onChange: (isOrchestrator) => { showKind(isOrchestrator); showWhere(isOrchestrator); } });
  showKind(check.input.checked);
  showWhere(check.input.checked);
  prompt.value = prefill.prompt ?? '';
  const submit = uiButton('Démarrer', { tone: 'primary', type: 'submit' });
  const form = el('form', { method: 'dialog' },
    el('h3', {}, 'Nouvelle session'),
    prefill.todo ? el('p', { class: 'muted' }, `Depuis le backlog [todo:${prefill.todo}]`) : '',
    where,
    el('label', { class: 'field-label' }, 'Nom', title),
    el('label', { class: 'field-label' }, 'Premier prompt', prompt),
    check.node, hint,
    el('div', { class: 'actions' }, uiButton('Annuler', { onclick: () => dialog.close() }), submit));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const isOrchestrator = check.input.checked;
    if (!isOrchestrator && !prompt.value.trim()) return prompt.focus();
    submit.disabled = true;
    submit.textContent = 'Démarrage…';
    const fields = { repo: repo.value, prompt: prompt.value, title: title.value, ...(prefill.space ? { space: prefill.space } : {}) };
    const started = isOrchestrator ? await api.startOrchestrator({ label: title.value, repo: repo.value, prompt: prompt.value }) : await api.start(fields);
    if (!started.ok) {
      submit.disabled = false;
      submit.textContent = 'Démarrer';
      return toast(started.data?.message || 'Le démarrage a échoué.');
    }
    S.followStarted?.(started);
    if (isOrchestrator) S.reloadOrchestrators?.();
    dialog.close();
    const launched = isOrchestrator ? 'Orchestrateur lancé.' : 'Session lancée.';
    toast(started.data?.isWaiting ? 'Claude attend une réponse dans son onglet avant de commencer, souvent pour faire confiance au dossier. Le prompt partira ensuite.' : launched);
    S.recent = null;
  });
  dialog.replaceChildren(form);
  dialog.showModal();
  const keep = keepUiWhileOpen(dialog, START_FLOW_KEY, { kind: 'new', repo: repo.value, space: prefill.space ?? null, spaceLabel: prefill.spaceLabel ?? null, spaceDir: prefill.spaceDir ?? null, title: title.value, prompt: prompt.value, todo: prefill.todo ?? null, isOrchestrator: check.input.checked });
  form.addEventListener('input', () => keep({ title: title.value, prompt: prompt.value }));
  form.addEventListener('change', () => keep({ isOrchestrator: check.input.checked }));
  prompt.focus();
}

// The « ＋ » flow open when the page reloaded (a claudar restart reloads it) comes back where it was.
export const START_FLOW_KEY = 'startFlow';
export function resumeStartFlow() {
  const flow = startFlowOf(recallUi(START_FLOW_KEY));
  if (!flow) return;
  if (flow.kind === 'new') openStart(flow);
  else if (flow.kind === 'recent') { S.recentQuery = flow.query; openRecent(); }
  else if (flow.kind === 'backlog') openBacklog({ query: flow.query, isOrchestrator: flow.isOrchestrator });
  else openTicketPicker({ query: flow.query });
}

export function startFromUrl() {
  const param = new URLSearchParams(location.search).get('start');
  if (!param) return;
  history.replaceState(null, '', location.pathname);
  const value = decodeStartParam(param);
  if (value) openStart(value);
  else toast('Lien de démarrage illisible.');
}
