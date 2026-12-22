import { api, el, skeleton, toast } from './api.js';
import { uiButton, uiChip } from './ui.js';

// The journal's settings, inside Claudar's own settings window.
export function journalPanel() {
  const root = el('div', { class: 'jn-settings' }, skeleton({ kind: 'cards', count: 2, label: 'Chargement des réglages' }));
  const failed = () => root.replaceChildren(el('p', { class: 'muted' }, 'Le journal ne répond pas.'));
  const group = (title, hint, ...body) => el('section', { class: 'jn-group' }, el('h5', {}, title), hint ? el('p', { class: 'muted' }, hint) : '', ...body);

  const calendarPicker = (settings) => {
    const boxes = settings.calendars.map((c) => [c.id, el('input', { type: 'checkbox', checked: settings.calendarIds.includes(c.id) ? true : null, onchange: () => count() })]);
    const chosen = () => boxes.filter(([, box]) => box.checked).map(([id]) => id);
    const tally = uiChip('');
    const count = () => {
      const n = chosen().length;
      tally.textContent = n ? `${n} choisi(s)` : 'Principal seulement';
    };
    const tickAll = (isTicked) => { for (const [, box] of boxes) box.checked = isTicked; count(); };
    const tiles = el('div', { class: 'jn-cals' }, ...settings.calendars.map((c, i) => el('label', { class: 'jn-cal', title: c.name },
      boxes[i][1], el('span', { class: 'jn-check', 'aria-hidden': 'true' }, '✓'), el('span', { class: 'jn-cal-name' }, c.name))));
    const find = uiButton(settings.calendars.length ? 'Actualiser mes calendriers' : 'Chercher mes calendriers', {
      size: 'sm',
      onclick: async () => {
        find.disabled = true;
        tiles.replaceChildren(el('p', { class: 'jn-wait', role: 'status' }, el('i', { class: 'jn-spin', 'aria-hidden': 'true' }), 'Lecture de tes calendriers, environ 30 secondes…'),
          skeleton({ kind: 'cards', count: 3, label: 'Lecture de tes calendriers' }));
        const res = await api.journalCalendars();
        if (!res.ok) toast(res.data?.error ?? 'Refusé.');
        render({ ...settings, calendarIds: chosen(), calendars: res.ok ? res.data.calendars : settings.calendars });
      },
    });
    count();
    const bulk = boxes.length ? [uiButton('Tout', { size: 'sm', tone: 'ghost', onclick: () => tickAll(true) }), uiButton('Aucun', { size: 'sm', tone: 'ghost', onclick: () => tickAll(false) }), tally] : [];
    const node = group('Calendriers des réunions', 'Coche tous ceux que « Synchroniser l’agenda » doit lire.', el('div', { class: 'jn-bar' }, ...bulk, find), tiles);
    return { node, chosen };
  };

  const render = (settings) => {
    const calendars = calendarPicker(settings);
    const time = (value, label) => el('input', { type: 'time', value, 'aria-label': label });
    const work = [time(settings.workHours.start, 'Début'), time(settings.workHours.end, 'Fin')];
    const hasLunch = el('input', { type: 'checkbox', checked: settings.lunch ? true : null, 'aria-label': 'Dîner' });
    const lunch = [time(settings.lunch?.start ?? '12:00', 'Début du dîner'), time(settings.lunch?.end ?? '13:00', 'Fin du dîner')];
    const ics = el('input', { type: 'password', class: 'jn-ics', autocomplete: 'off', 'aria-label': 'Adresse iCal', placeholder: settings.calendarIcsSet ? 'Enregistrée (jamais réaffichée)' : 'https://calendar.google.com/calendar/ical/…/basic.ics' });
    const save = async (patch) => {
      const res = await api.journalSave(patch);
      if (!res.ok) return toast(res.data?.error ?? 'Refusé.');
      toast('Réglages du journal enregistrés.');
      render(res.data);
    };
    const apply = () => save({
      workHours: { start: work[0].value, end: work[1].value },
      lunch: hasLunch.checked ? { start: lunch[0].value, end: lunch[1].value } : null,
      ...(ics.value.trim() ? { calendarIcs: ics.value.trim() } : {}),
      calendarIds: calendars.chosen(),
    });
    root.replaceChildren(
      group('Journée', 'Les trous ne sont cherchés que dans les heures de travail, hors dîner.',
        el('div', { class: 'jn-hours' }, el('span', {}, 'Heures de travail'), work[0], work[1],
          el('label', { class: 'jn-lunch' }, hasLunch, 'Dîner'), lunch[0], lunch[1])),
      calendars.node,
      group('Agenda en direct', 'Une adresse iCal privée lit ton agenda en direct, à la place de la synchronisation.', ics),
      el('div', { class: 'jn-actions' }, uiButton('Enregistrer', { tone: 'primary', onclick: apply }),
        settings.calendarIcsSet ? uiButton('Retirer l’adresse iCal', { tone: 'ghost', onclick: () => save({ calendarIcs: '' }) }) : ''));
  };

  api.journalSettings().then((res) => (res.ok ? render(res.data) : failed()), failed);
  return root;
}
