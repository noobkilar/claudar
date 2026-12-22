import { el } from './api.js';
import { recallUi, rememberUi } from './uistate.js';
import { tourCardPlace } from './format.js';
import { uiButton, uiSegmented } from './ui.js';
import { LANGUAGES, currentLanguage } from './i18n.js';
import { isPhone, showPhoneView, setHeaderOpen, keepPhoneView } from './phone.js';

// The guided tour: a spotlight on each part of the page and a card that says what it is for. Shown once
// per browser, replayed from Settings › Aide. A step whose part is not on screen (an addon off, a dock
// folded) is left out. On a narrow window a step first opens what holds its part: `view`, `inHeaderMenu`,
// and `phone` overrides it where the part or its wording differs.
const TOUR_DONE_KEY = 'tour.done';
const TOUR_PAD = 8;
const TOUR_RESUME_KEY = 'tour.resume';

export const TOUR_STEPS = [
  { title: 'Bienvenue dans Claudar', text: 'Le poste de pilotage de tes sessions Claude Code : tout ce qu’elles font, au même endroit, sur ta machine. Une minute de visite, et tu sais où tout se trouve.' },
  { selector: '#limits', title: 'Ton compte', text: 'Ce qu’il te reste de ta limite sur 5 heures et sur 7 jours. Chaque session affiche la part qu’elle en a consommée.' },
  { selector: '.space-act.is-add', view: 'sessions', title: 'Démarrer une session', text: 'Le + d’un espace ouvre le menu : une session neuve dans le dossier de l’espace, une session depuis une tâche du backlog ou, si tes tickets sont reliés, depuis un ticket, ou une reprise (récente ou par identifiant).' },
  { selector: '#menu', view: 'sessions', title: 'Tes sessions', text: 'Toutes tes sessions, rangées par espace, avec leur état : au travail, au repos ou en attente de toi. Sur chaque carte, ⋯ ouvre le menu (renommer, résumer, relancer, fermer) et ✕ ferme la session. Glisse une carte sur un autre espace pour l’y déplacer ; « + Nouvel espace » en crée un. Un orchestrateur garde ses sous-sessions sous lui. « Hors Claudar » signale une session lancée ailleurs : un clic la rouvre dans Claudar.' },
  { selector: '#conv-head', view: 'chat', needsContent: true, title: 'La session choisie', text: 'Son nom, son état, sa part des limites et l’interrupteur Remote. En dessous, le modèle et l’effort se changent d’un clic.' },
  { selector: '#conversation', view: 'chat', title: 'La conversation', text: 'Ce que la session dit et fait, en direct. Chaque appel d’outil est une ligne repliée : un clic l’ouvre en entier, et les commandes obscures sont résumées en une phrase.' },
  { selector: '#composer', view: 'chat', title: 'Lui écrire', text: 'Tape ici pour lui parler. Un message envoyé pendant qu’elle travaille attend la fin du tour, sauf si tu cliques « Envoyer maintenant ». Tu peux joindre des images et des fichiers, et dicter au micro.' },
  { title: 'Elles se parlent', text: 'Les sessions peuvent s’écrire entre elles : un orchestrateur confie du travail à ses sous-sessions, une session demande un avis à une autre. Un message reçu passe avant ce qu’elle faisait, puis elle reprend où elle en était. L’expéditeur précise s’il change son travail et s’il attend une réponse.' },
  { selector: '.dock-bottom', title: 'Les onglets du bas', text: 'Tests, Scripts, Tâches, Sous-agents et Sous-sessions font partie de Claudar : fixes, toujours là. L’horloge de chaque onglet ouvre son historique ; « Auto » (Tests, Scripts, Tâches) ouvre le panneau quand quelque chose tourne.',
    phone: { selector: '#phone-addons .dock-tabs', view: 'addons', title: 'Les onglets de Claudar', text: 'Tests, Scripts, Tâches, Sous-agents et Sous-sessions font partie de Claudar : fixes, toujours là. L’horloge de chaque onglet ouvre son historique.' } },
  { selector: '.dock-right', title: 'Les panneaux', text: 'Les addons activés s’affichent ici. Glisse un onglet vers un autre bord pour le déplacer, clic droit pour le déplacer ou le retirer.',
    phone: { selector: '#phone-nav', view: 'addons', title: 'Une vue à la fois', text: 'Sur une fenêtre étroite, la barre du bas passe des sessions à la conversation et aux addons. Les addons activés s’ajoutent aux onglets de la vue « Addons ».' } },
  { selector: '#backlog-btn', inHeaderMenu: true, title: 'Le backlog', text: 'Ce qui reste à faire plus tard. Les sessions y notent d’elles-mêmes un suivi ou un bug vu en passant, et tu peux en démarrer une depuis une tâche.' },
  { selector: '#journal-btn', inHeaderMenu: true, title: 'Le journal', text: 'Ta journée reconstituée : une colonne par session, les trous, et l’agenda.' },
  { selector: '#boards-btn', inHeaderMenu: true, title: 'Les boards', text: 'Tes tableaux de bord et artefacts, ajoutés dans Réglages › Boards : un clic les ouvre depuis la barre du haut.' },
  { selector: '#open-settings', inHeaderMenu: true, title: 'Les réglages', text: 'Où placer les addons, en ajouter depuis le catalogue « Claudar Official » (Réglages › Addons), choisir le thème, les raccourcis de saisie et ton profil.' },
  { title: 'C’est parti', text: 'Tu peux relancer cette visite à tout moment : Réglages › Aide.' },
];

const rectOf = (node) => { const r = node?.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null; };
export const tourStepNow = (step, isNarrow) => (isNarrow && step.phone ? { ...step, ...step.phone } : step);
const targetOf = (step) => (step.selector ? document.querySelector(step.selector) : null);
// The session header keeps its height with no session: lit, it would show an empty strip.
const isOnScreen = (step) => rectOf(targetOf(step)) && (!step.needsContent || targetOf(step).childElementCount > 0);
function revealStep(step) {
  if (!isPhone()) return;
  setHeaderOpen(Boolean(step.inHeaderMenu));
  if (step.view) showPhoneView(step.view);
}

const stepsOnScreen = () => TOUR_STEPS.filter((s) => {
  if (!s.selector) return true;
  const step = tourStepNow(s, isPhone());
  revealStep(step);
  return isOnScreen(step);
});

let running = null;

export function startTour(from = 0) {
  if (running) return;
  const restoreView = keepPhoneView();
  const steps = stepsOnScreen();
  // Looking for the steps walked through the views: the first one opens on the view it was started from.
  restoreView();
  const bars = el('div', { class: 'tour-bars', 'aria-hidden': 'true' }, ...steps.map(() => el('i', {})));
  const count = el('p', { class: 'tour-count' });
  const title = el('h3', { id: 'tour-title' });
  const text = el('p', { class: 'tour-text' });
  const skip = uiButton('Passer la visite', { tone: 'ghost', size: 'sm', onclick: () => finish() });
  const prev = uiButton('Précédent', { size: 'sm', onclick: () => go(at - 1) });
  const next = uiButton('Suivant', { tone: 'primary', size: 'sm', onclick: () => (at === steps.length - 1 ? finish() : go(at + 1)) });
  const logo = el('i', { class: 'tour-logo', 'aria-hidden': 'true' });
  logo.innerHTML = document.querySelector('.brand-logo')?.innerHTML ?? '';
  // The page reads its language once at load: switching reloads, and the tour comes back on the same step.
  const lang = uiSegmented({ label: 'Langue', class: 'tour-lang', value: currentLanguage(), options: LANGUAGES.map(([key, label, long]) => ({ key, text: label, title: long })),
    onPick: (code) => { if (code === currentLanguage()) return; rememberUi('lang', code); rememberUi(TOUR_RESUME_KEY, at); location.reload(); } });
  const card = el('div', { class: 'tour-box', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tour-title' }, logo, el('div', { class: 'tour-top' }, count, lang), bars, title, text, el('div', { class: 'tour-actions' }, skip, el('span', { class: 'tour-gap' }), prev, next));
  const spot = el('div', { class: 'tour-spot' });
  const root = el('div', { class: 'tour' }, spot, card);
  let at = 0;

  const current = () => tourStepNow(steps[at], isPhone());

  function place() {
    const step = current();
    const target = step.selector ? targetOf(step) : null;
    const box = rectOf(target);
    const lit = box ? { x: box.x - TOUR_PAD, y: box.y - TOUR_PAD, w: box.w + TOUR_PAD * 2, h: box.h + TOUR_PAD * 2 } : null;
    root.classList.toggle('is-centered', !lit);
    if (lit) Object.assign(spot.style, { left: `${lit.x}px`, top: `${lit.y}px`, width: `${lit.w}px`, height: `${lit.h}px` });
    else Object.assign(spot.style, { left: `${innerWidth / 2}px`, top: `${innerHeight / 2}px`, width: '0px', height: '0px' });
    const spot2 = tourCardPlace(lit, { w: card.offsetWidth, h: card.offsetHeight }, { w: innerWidth, h: innerHeight });
    Object.assign(card.style, { left: `${spot2.left}px`, top: `${spot2.top}px` });
    card.dataset.side = spot2.side;
  }

  function show() {
    const step = current();
    revealStep(step);
    targetOf(step)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    title.textContent = step.title;
    text.textContent = step.text;
    place();
  }

  // The narrow layout follows its media query after the resize event.
  const onResize = () => requestAnimationFrame(() => { if (running) show(); });

  function go(index) {
    at = Math.max(0, Math.min(index, steps.length - 1));
    count.textContent = `${at + 1} / ${steps.length}`;
    [...bars.children].forEach((bar, i) => bar.classList.toggle('is-done', i <= at));
    prev.hidden = at === 0;
    next.textContent = at === steps.length - 1 ? 'Commencer' : 'Suivant';
    card.classList.remove('is-in');
    void card.offsetWidth;
    card.classList.add('is-in');
    show();
    next.focus({ preventScroll: true });
  }

  const onKey = (e) => {
    if (e.key === 'Escape') finish();
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { if (e.target === document.body || e.key === 'ArrowRight') { e.preventDefault(); if (at === steps.length - 1) finish(); else go(at + 1); } }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
  };
  function finish() {
    // Finishing must not flip a language the visitor never chose.
    if (recallUi('lang') == null) rememberUi('lang', currentLanguage());
    rememberUi(TOUR_DONE_KEY, true);
    rememberUi(TOUR_RESUME_KEY, null);
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', onResize);
    restoreView();
    root.classList.add('is-leaving');
    setTimeout(() => root.remove(), 250);
    running = null;
  }

  running = root;
  document.body.append(root);
  addEventListener('keydown', onKey, true);
  addEventListener('resize', onResize);
  go(from);
}

export async function whenReady(isReady, { timeoutMs = 5000, stepMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (!isReady() && Date.now() < deadline) await new Promise((done) => setTimeout(done, stepMs));
}

// On the first opening only. An automated browser is left alone: its first click would hit the tour.
export async function maybeStartTour(isReady = () => true) {
  const resume = recallUi(TOUR_RESUME_KEY, null);
  if (resume == null && (recallUi(TOUR_DONE_KEY, false) || navigator.webdriver)) return;
  await whenReady(isReady);
  rememberUi(TOUR_RESUME_KEY, null);
  startTour(Number(resume) || 0);
}
