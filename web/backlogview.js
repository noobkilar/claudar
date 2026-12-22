import { el, api, toast } from './api.js';
import { backlogSections, ticketLabel, taskStartPrefill, changedFields } from './format.js';
import { compileDictionary, currentLanguage } from './i18n.js';
import { EN } from './i18n-en.js';
import { uiButton, uiChip, uiConfirm, uiEmpty, uiWindowHead, uiPager } from './ui.js';
import { keepUiWhileOpen } from './uistate.js';
import { openStart, START_FLOW_KEY } from './start.js';
import { spaceWhere } from './menu.js';
import { orchestratorCheck } from './orchestrator.js';

// The developer's own backlog: the header button and its window.
const blTranslated = (text) => (currentLanguage() === 'en' ? compileDictionary(EN)(text) : text);

let blData = null;
let blShowsDone = false;
let blQuery = '';
let blList = null;
let blForm = null;
let blCheck = null;

const blDialog = () => document.getElementById('backlog-dialog');

export function backlogChanged(data) {
  blData = data;
  const count = document.getElementById('backlog-count');
  const open = data.tasks.filter((t) => t.status === 'open').length;
  if (count) { count.textContent = String(open); count.hidden = !open; }
  if (blList?.isConnected) blRender();
}

export async function loadBacklog() {
  const res = await api.backlog();
  if (res.ok) backlogChanged(res.data);
}

export function startBacklogButton() {
  document.getElementById('backlog-btn').addEventListener('click', () => openBacklog());
  loadBacklog();
}

async function blSend(request) {
  const res = await request;
  if (!res.ok) toast(res.data?.message ?? 'La tâche n’a pas été enregistrée.');
  return res.ok;
}

async function blEdit(task = null, { focus = 'title' } = {}) {
  const res = await api.repos();
  const repos = res.ok ? res.data.repos : [];
  const known = task?.repo && !repos.includes(task.repo) ? [task.repo, ...repos] : repos;
  const fields = {
    title: el('input', { name: 'title', required: true, maxlength: 200, placeholder: 'Titre de la tâche', value: task?.title ?? '' }),
    repo: el('select', { name: 'repo' }, el('option', { value: '' }, 'Aucun repo'), ...known.map((r) => el('option', { value: r, selected: r === task?.repo || null }, r))),
    note: el('textarea', { name: 'note', maxlength: 4000, placeholder: 'Ce qui reste à faire, et où' }),
    ticketUrl: el('input', { name: 'ticketUrl', type: 'url', placeholder: 'URL du ticket (GitHub, GitLab, Jira, ClickUp…)', value: task?.ticket?.url ?? '' }),
  };
  fields.note.value = task?.note ?? '';
  const valuesNow = () => Object.fromEntries(Object.entries(fields).map(([key, node]) => [key, node.value]));
  const initial = valuesNow();
  const close = () => blForm.replaceChildren();
  const form = el('form', { class: 'task-form' }, fields.title, fields.repo, fields.note, fields.ticketUrl,
    el('div', { class: 'actions' }, uiButton('Annuler', { onclick: close }), uiButton('Enregistrer', { tone: 'primary', type: 'submit' })));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = valuesNow();
    if (await blSend(task ? api.updateTask(task.id, changedFields(initial, values)) : api.addTask(values))) close();
  });
  blForm.replaceChildren(form);
  fields[focus].focus();
}

function blStart(task) {
  blDialog().close();
  openStart({ ...blSpace, ...taskStartPrefill(task, { isOrchestrator: blCheck.input.checked, language: currentLanguage() }) });
}

function blRow(task) {
  const isDone = task.status === 'done';
  const button = (label, onclick, attrs = {}) => uiButton(label, { size: 'sm', onclick, ...attrs });
  return el('div', { class: `task-row${isDone ? ' is-done' : ''}` },
    el('div', { class: 'task-main' },
      el('span', { class: 'task-title' }, task.title),
      task.note ? el('span', { class: 'task-note', title: task.note }, task.note) : '',
      task.ticket
        ? el('a', { class: 'task-ticket', href: task.ticket.url, target: '_blank', rel: 'noreferrer' }, `${ticketLabel(task.ticket.url)} ↗`)
        : button('Lier un ticket', () => blEdit(task, { focus: 'ticketUrl' }), { tone: 'ghost', class: 'task-link' })),
    el('div', { class: 'task-actions' },
      isDone ? '' : button('Démarrer', () => blStart(task), { tone: 'primary' }),
      button(isDone ? 'Rouvrir' : 'Terminer', () => blSend(api.updateTask(task.id, { status: isDone ? 'open' : 'done' }))),
      button('Modifier', () => blEdit(task)),
      button('Supprimer', async () => { if (await uiConfirm({ title: 'Supprimer cette tâche ?', text: task.title, confirm: 'Supprimer', tone: 'danger' })) blSend(api.deleteTask(task.id)); }, { tone: 'ghost' })));
}

function blRender() {
  if (!blData) return;
  if (!blData.isAvailable) return blList.replaceChildren(uiEmpty('Le fichier du backlog est illisible : backlog.json, dans le dossier d’état de Claudar.'));
  const { open, done } = backlogSections(blData.tasks, blQuery);
  const sections = open.map((g) => el('section', { class: 'task-group' },
    el('h4', { class: 'task-repo' }, g.repo ?? 'Sans repo', uiChip(String(g.tasks.length))),
    ...uiPager(g.tasks, { key: `backlog:${g.repo}`, render: blRow })));
  blList.replaceChildren(
    ...(sections.length ? sections : blQuery && done.length ? [] : [uiEmpty(blQuery ? 'Aucune tâche ne correspond.' : 'Rien en attente.')]),
    done.length ? el('details', { class: 'task-done', open: blShowsDone || Boolean(blQuery), ontoggle: (e) => { blShowsDone = e.target.open; } }, el('summary', {}, `Terminées (${done.length})`), ...uiPager(done, { key: 'backlog:done', render: blRow })) : '');
}

let blSpace = {};

export function openBacklog({ query = '', isOrchestrator = false, space = {} } = {}) {
  blSpace = space;
  const dialog = blDialog();
  blQuery = query;
  blList = el('div', { class: 'recent-list task-list' });
  blForm = el('div', {});
  let keep = null;
  blCheck = orchestratorCheck({ checked: isOrchestrator, onChange: (checked) => keep?.({ isOrchestrator: checked }) });
  const search = el('input', { type: 'search', placeholder: 'Chercher une tâche, un repo, un ticket…', value: query, oninput: (e) => { blQuery = e.target.value; keep?.({ query: blQuery }); blRender(); } });
  dialog.replaceChildren(el('div', { class: 'recent-dialog' },
    uiWindowHead('Backlog', { class: 'recent-head', onClose: () => dialog.close() }),
    blSpace.space ? spaceWhere(blSpace) : '',
    blCheck.node,
    el('div', { class: 'recent-tools is-row' }, search, uiButton('Nouvelle tâche', { onclick: () => blEdit() })),
    blForm, blList));
  blRender();
  loadBacklog();
  if (!dialog.open) dialog.showModal();
  keep = keepUiWhileOpen(dialog, START_FLOW_KEY, { kind: 'backlog', query, isOrchestrator });
  search.focus();
}
