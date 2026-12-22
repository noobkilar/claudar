import { S, el, api, toast, skeleton } from './api.js';
import { addonInfoOf, addonMore, placementControls, scopeBadge } from './dock.js';
import { addonCard } from './addoncard.js';
import { uiButton, uiCard, uiChip, uiConfirm, uiEmpty, uiSwitch } from './ui.js';

// Réglages › Addons, « Disponibles »: the addons of every catalog, installed in two steps.
const MK_STATE_CHIP = { installed: ['Installé', 'ok'], update: ['Mise à jour disponible', 'warn'], reinstall: ['Installé', 'neutral'] };
const MK_RESTART_POLL_MS = 1_000;

const mkShort = (commit) => (commit ? commit.slice(0, 7) : '');
const mkFailed = (res) => toast(res.data?.message ?? 'La demande a échoué.');

const mkGiven = (title, items) => (items?.length
  ? [el('h4', {}, title), ...items.flatMap(([name, text]) => [el('p', { class: 'muted' }, name), el('pre', { class: 'mk-given' }, text)])]
  : []);
const mkOverBudget = (entry) => (entry?.isOverRuleBudget ? el('p', { class: 'muted' }, 'Ses rules ne tiennent pas dans ce que les sessions reçoivent : ni elles ni ses skills ne leur sont donnés.') : '');

async function mkApply(res) {
  if (!res.ok) return mkFailed(res);
  if (res.data.restart === 'manual') return toast('Relance claudar serve pour appliquer le changement.');
  if (res.data.restart === 'restarting') {
    toast('Claudar redémarre…');
    const answers = async () => { try { return (await api.marketplace()).ok; } catch { return false; } };
    do await new Promise((r) => setTimeout(r, MK_RESTART_POLL_MS * 2)); while (!await answers());
  }
  location.reload();
}

function mkPreview(preview, close) {
  const { manifest } = preview;
  const confirmButton = uiButton('Confirmer', {
    tone: 'primary',
    onclick: async () => { confirmButton.disabled = true; await mkApply(await api.marketInstall(preview.token)); },
  });
  return el('div', { class: 'mk-preview' },
    el('p', {}, 'Ce code tourne avec tes droits et peut écrire dans tes sessions.'),
    el('p', { class: 'muted' }, `${preview.source}${preview.path ? ` · ${preview.path}` : ''} · ${mkShort(preview.commit)} · ${manifest.version ?? ''}`),
    preview.link ? el('a', { href: preview.link, target: '_blank', rel: 'noopener' }, 'Voir le code ↗') : '',
    el('pre', { class: 'mk-manifest' }, JSON.stringify(manifest, null, 2)),
    ...mkGiven('Rules données aux sessions', preview.rules?.map((r) => [r.path, r.text])),
    ...mkGiven('Skills donnés aux sessions', preview.skills?.map((s) => [s.name, s.text])),
    ...mkGiven('Commandes (CLI) données aux sessions', preview.bin?.map((b) => [b.name, b.text])),
    el('div', { class: 'mk-actions' }, confirmButton, uiButton('Annuler', { onclick: close })));
}

const mkRemove = (id) => uiButton('Retirer', { size: 'sm', tone: 'danger', onclick: async () => { if (await uiConfirm({ title: 'Retirer cet addon ?', confirm: 'Retirer', tone: 'danger' })) await mkApply(await api.marketRemove(id)); } });
const showSwitch = (button, isOn) => { button.setAttribute('aria-checked', String(isOn)); button.classList.toggle('on', isOn); };
const mkSwitch = (installed) => uiSwitch({ label: `Activer ${installed.name ?? installed.id}`, isOn: installed.isOn, onToggle: async (button) => {
  const isOn = button.getAttribute('aria-checked') !== 'true';
  showSwitch(button, isOn);
  const res = await api.addonSwitch(installed.id, isOn);
  if (res.ok) return;
  showSwitch(button, !isOn);
  mkFailed(res);
} });

// Installed from a folder, or from a catalog since removed: still removable here.
function mkUnlisted(catalogs) {
  const listed = new Set(catalogs.flatMap((c) => c.addons.map((a) => a.id)));
  const others = (S.catalog?.addons ?? []).filter((a) => a.origin === 'installed' && !listed.has(a.id));
  if (!others.length) return '';
  return el('section', { class: 'mk-catalog' }, el('div', { class: 'mk-catalog-head' }, el('h4', {}, 'Installés hors catalogue')),
    el('div', { class: 'mk-grid' }, ...others.map((a) => uiCard([el('h4', {}, a.name), el('p', { class: 'muted' }, a.source ?? ''), mkOverBudget(a), el('div', { class: 'mk-actions' }, mkRemove(a.id), mkSwitch(a))], { tag: 'article', class: 'mk-card' }))));
}

function mkCard(catalog, addon) {
  const slot = el('div', {});
  const ask = async (button) => {
    button.disabled = true;
    const res = await api.marketPreview(catalog.url, addon.id);
    button.disabled = false;
    if (!res.ok) return mkFailed(res);
    slot.replaceChildren(mkPreview(res.data, () => slot.replaceChildren()));
  };
  const action = (label, tone) => { const b = uiButton(label, { size: 'sm', tone, onclick: () => ask(b) }); return b; };
  const installed = S.catalog?.addons.find((a) => a.id === addon.id && a.origin === 'installed');
  const [chip, tone] = MK_STATE_CHIP[addon.state] ?? [];
  return addonCard({
    name: addon.name, tags: [scopeBadge(addon), chip ? uiChip(chip, { tone }) : ''], description: addon.description,
    entry: installed ? { gives: installed.gives, hasWeb: Boolean(installed.webPath), needs: installed.needs } : addon.facts,
    notices: [
      addon.wasUsed ? el('p', { class: 'mk-notice' }, 'Tu l’utilisais : installe-le pour le retrouver.') : '',
      addon.state === 'other' ? el('p', { class: 'muted' }, `Déjà installé depuis ${addon.installedFrom ?? 'un dossier'}`) : '',
      mkOverBudget(installed),
    ],
    controls: [
      ...placementControls(addon.id),
      addon.state === 'available' ? action('Installer', 'primary') : '',
      addon.state === 'update' ? action('Mettre à jour', 'primary') : '',
      addon.state === 'reinstall' ? action('Réinstaller') : '',
      addon.state === 'available' ? '' : mkRemove(addon.id),
      installed && addon.state !== 'available' ? mkSwitch(installed) : '',
    ].filter(Boolean),
    more: [installed?.origin === 'installed' ? addonMore(installed) : '', slot],
    isOff: Boolean(installed) && !installed.isOn,
  });
}

function mkCatalog(catalog, reload) {
  return el('section', { class: 'mk-catalog' },
    el('div', { class: 'mk-catalog-head' }, el('h4', {}, catalog.name, catalog.isOfficial ? uiChip('Catalogue officiel', { tone: 'ok' }) : ''), el('small', { class: 'muted' }, catalog.url),
      catalog.isDefault ? '' : uiButton('Retirer le catalogue', { size: 'sm', onclick: async () => { const res = await api.marketCatalogRemove(catalog.url); if (!res.ok) return mkFailed(res); reload(); } })),
    catalog.error ? el('p', { class: 'muted' }, `Catalogue injoignable : ${catalog.error}`) : '',
    catalog.skipped.length ? el('p', { class: 'muted' }, `Entrées ignorées : ${catalog.skipped.join(', ')}`) : '',
    catalog.addons.length ? el('div', { class: 'mk-grid' }, ...catalog.addons.map((a) => mkCard(catalog, a))) : uiEmpty('Aucun addon dans ce catalogue.'));
}

// The catalogs and what they offer: the second half of Réglages › Addons.
export function availableAddons() {
  const list = el('div', {});
  const load = async (isForced) => {
    list.replaceChildren(skeleton({ kind: 'cards', count: 2, label: 'Lecture des catalogues' }));
    const res = await api.marketplace(isForced);
    if (!res.ok) return list.replaceChildren(uiEmpty('Impossible de lire les catalogues.'));
    const used = res.data.catalogs.flatMap((c) => c.addons).filter((a) => a.wasUsed);
    list.replaceChildren(...(used.length ? [el('p', { class: 'mk-notice' }, used.length > 1 ? 'Tu utilisais des addons qui ne sont plus dans Claudar : ils viennent de Claudar Official, installe-les pour les retrouver.' : 'Tu utilisais un addon qui n’est plus dans Claudar : il vient de Claudar Official, installe-le pour le retrouver.')] : []), ...res.data.catalogs.map((c) => mkCatalog(c, load)), mkUnlisted(res.data.catalogs));
  };
  const field = el('input', { type: 'text', placeholder: 'https://github.com/…/catalogue.git', 'aria-label': 'Adresse d’un catalogue' });
  const add = uiButton('Ajouter le catalogue', {
    onclick: async () => {
      if (!field.value.trim()) return;
      add.disabled = true;
      const res = await api.marketCatalogAdd(field.value.trim());
      add.disabled = false;
      if (!res.ok) return mkFailed(res);
      field.value = '';
      load();
    },
  });
  load();
  return el('div', { class: 'mk' },
    el('h5', { class: 'ad-group' }, 'Les catalogues'),
    el('p', { class: 'muted settings-lead' }, 'Claudar Official est intégré : rien n’est livré avec Claudar, tu choisis ce que tu installes. Un autre catalogue est un dépôt git qui contient un fichier marketplace.json.'),
    el('div', { class: 'mk-add' }, field, add, uiButton('Actualiser', { onclick: () => load(true) })),
    list);
}
