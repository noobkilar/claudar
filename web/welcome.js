import { el, api, toast, S } from './api.js';
import { recallUi, rememberUi } from './uistate.js';
import { uiButton, uiCard, uiSegmented } from './ui.js';
import { LANGUAGES, currentLanguage } from './i18n.js';
import { webProfile } from './format.js';
import { shownVariant, VARIANT_LABEL } from './theme-settings.js';
import { startTour } from './tour.js';
import { folderChoice } from './spacedialog.js';

const WELCOME_DONE_KEY = 'welcome.done';
const SOURCES = [['', 'Aucune'], ['github', 'GitHub'], ['gitlab', 'GitLab'], ['jira', 'Jira']];

const labelled = (text, hint, control) => uiCard([text, hint ? el('small', { class: 'muted' }, hint) : '', control], { tag: 'div', class: 'field-label welcome-field' });

// Waits for the restarted server, then reloads: the tour picks up on the new page.
async function reloadWhenBack() {
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    if ((await api.profile()).ok) break;
  }
  location.reload();
}

function openWelcome(view) {
  return new Promise((resolve) => {
    const draft = { workspace: null, rootSpace: 'root', source: '', jira: '' };
    const root = el('input', { class: 'ui-field', value: draft.rootSpace, maxlength: '40', 'aria-label': 'Nom de l’espace root' });
    const jira = el('input', { class: 'ui-field', placeholder: 'https://monsite.atlassian.net', 'aria-label': 'Adresse du site Jira', hidden: true });
    const failure = el('p', { class: 'pf-error', hidden: true });
    const language = uiSegmented({ label: 'Langue', class: 'lang-pill', value: currentLanguage(), options: LANGUAGES.map(([code, short, long]) => ({ key: code, text: short, title: long })),
      onPick: (code) => { if (code === currentLanguage()) return; rememberUi('lang', code); location.reload(); } });
    const theme = uiSegmented({ label: 'Thème', value: shownVariant(), options: ['dark', 'light'].map((v) => ({ key: v, text: VARIANT_LABEL[v] })), onPick: (v) => S.chrome?.setVariant(v) });
    const source = uiSegmented({ label: 'Source des tickets', value: '', options: SOURCES.map(([key, text]) => ({ key, text })), onPick: (key) => { draft.source = key; jira.hidden = key !== 'jira'; } });
    const folder = folderChoice({ start: webProfile().workspace, onChoose: (f) => { draft.workspace = f.path; } });
    const logo = el('i', { class: 'welcome-logo', 'aria-hidden': 'true' });
    logo.innerHTML = document.querySelector('.brand-logo')?.innerHTML ?? '';
    const start = uiButton('Commencer', { tone: 'primary', type: 'submit', value: 'ok', autofocus: true });

    const dialog = el('dialog', { class: 'ui-modal welcome' },
      el('form', { method: 'dialog' },
        el('div', { class: 'welcome-head' }, logo,
          el('div', { class: 'welcome-title' }, el('h3', {}, 'Bienvenue dans Claudar'),
            el('p', { class: 'muted' }, 'Quelques réglages pour démarrer. Tout se change plus tard dans Réglages.')),
          language),
        labelled('Thème', null, theme),
        labelled('Dossier de tes projets', 'Là où vivent tes dépôts. Les sessions sans dépôt s’y ouvrent.', folder.node),
        labelled('Nom de l’espace root', 'L’espace des sessions lancées sans dépôt. Tu pourras le renommer.', root),
        labelled('Source des tickets', 'Jira, GitHub ou GitLab : le jeton de Jira se règle ensuite dans Réglages › Profil.', el('div', {}, source, jira)),
        failure,
        el('div', { class: 'actions' }, uiButton('Plus tard', { type: 'button', onclick: () => dialog.close('later') }), start)));
    dialog.addEventListener('cancel', (ev) => ev.preventDefault());
    dialog.addEventListener('close', async () => {
      const choice = dialog.returnValue;
      dialog.remove();
      if (choice === 'later') { rememberUi(WELCOME_DONE_KEY, true); return resolve(false); }
      resolve(await save());
    });

    async function save() {
      const values = { workspace: draft.workspace, rootSpace: root.value.trim() };
      if (draft.source) values.ticketSources = [draft.source];
      if (draft.source === 'jira' && jira.value.trim()) values.jira = { site: jira.value.trim() };
      const res = await api.profileSave(values);
      if (!res.ok) { toast('Profil non enregistré : règle-le dans Réglages › Profil.'); return false; }
      rememberUi(WELCOME_DONE_KEY, true);
      if (res.data.canRestart && res.data.needsRestart) {
        rememberUi('tour.resume', 0);
        toast('Claudar redémarre pour appliquer ces réglages.');
        await api.profileRestart();
        reloadWhenBack();
        return true;
      }
      return false;
    }

    document.body.append(dialog);
    dialog.showModal();
  });
}

// First opening with no profile file, or one install.sh just created. Resolves true when the page is restarting, false otherwise: then the tour starts.
export async function maybeWelcome() {
  const isForced = new URLSearchParams(location.search).has('welcome');
  if (!isForced && (recallUi(WELCOME_DONE_KEY, false) || recallUi('tour.done', false) || navigator.webdriver)) return false;
  const view = await api.profile();
  if (!view.ok || (!isForced && !view.data.isNew)) return false;
  const isRestarting = await openWelcome(view.data);
  if (!isRestarting) startTour();
  return true;
}
