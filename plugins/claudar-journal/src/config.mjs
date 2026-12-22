// The developer's own settings: ~/.config/claudar/journal/config.json (CLAUDAR_JOURNAL_CONFIG).
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const DEFAULTS = { workHours: { start: '09:00', end: '17:00' }, lunch: { start: '12:00', end: '13:00' } };
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const configPath = () => process.env.CLAUDAR_JOURNAL_CONFIG || join(homedir(), '.config', 'claudar', 'journal', 'config.json');

// A calendar id goes into the sync's prompt: no space nor quote.
const CALENDAR_ID = /^[^\s"'`\\]{1,200}$/;
const calendarsIn = (value) => (Array.isArray(value) ? value : [])
  .filter((c) => typeof c?.id === 'string' && CALENDAR_ID.test(c.id))
  .map((c) => ({ id: c.id, name: String(c.name ?? c.id).slice(0, 120) }));

const span = (value) => (value && HHMM.test(value.start) && HHMM.test(value.end) && value.start < value.end ? { start: value.start, end: value.end } : undefined);

export function readConfig(path = configPath()) {
  let raw = {};
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch {}
  return {
    workHours: span(raw.workHours) ?? DEFAULTS.workHours,
    lunch: raw.lunch === null ? null : span(raw.lunch) ?? DEFAULTS.lunch,
    // The private iCal address of the developer's calendar: read live on every build when set.
    calendarIcs: process.env.CLAUDAR_JOURNAL_CALENDAR_ICS || (typeof raw.calendarIcs === 'string' && /^https:\/\//.test(raw.calendarIcs) ? raw.calendarIcs : null),
    language: LANGUAGES.includes(raw.language) ? raw.language : 'fr',
    autostart: raw.autostart !== false,
    calendars: calendarsIn(raw.calendars),
    calendarIds: calendarsIn(raw.calendars).map((c) => c.id).filter((id) => raw.calendarIds?.includes?.(id)),
  };
}

const LANGUAGES = ['fr', 'en'];

function readRaw(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
}

// What the board may show: the iCal address is a secret, so only whether one is set.
export function publicSettings(config) {
  const { workHours, lunch, language, autostart, calendarIcs, calendars, calendarIds } = config;
  return { workHours, lunch, language, autostart, calendars, calendarIds, calendarIcsSet: Boolean(calendarIcs) };
}

// Merges a change from the settings panel into the file, keeping the keys it does not touch.
// An empty calendarIcs removes it.
export function writeSettings(patch, path = configPath()) {
  const raw = readRaw(path);
  if ('workHours' in patch) {
    if (!span(patch.workHours)) throw new Error('workHours must be two HH:MM, the start before the end');
    raw.workHours = span(patch.workHours);
  }
  if ('lunch' in patch) {
    if (patch.lunch !== null && !span(patch.lunch)) throw new Error('lunch must be null, or two HH:MM, the start before the end');
    raw.lunch = patch.lunch === null ? null : span(patch.lunch);
  }
  if ('language' in patch) {
    if (!LANGUAGES.includes(patch.language)) throw new Error(`language must be one of ${LANGUAGES.join(', ')}`);
    raw.language = patch.language;
  }
  if ('autostart' in patch) {
    if (typeof patch.autostart !== 'boolean') throw new Error('autostart must be true or false');
    raw.autostart = patch.autostart;
  }
  if ('calendars' in patch) {
    const calendars = calendarsIn(patch.calendars);
    if (!Array.isArray(patch.calendars) || calendars.length !== patch.calendars.length) throw new Error('calendars must be a list of { id, name }');
    raw.calendars = calendars;
  }
  if ('calendarIds' in patch) {
    const known = calendarsIn(raw.calendars).map((c) => c.id);
    if (!Array.isArray(patch.calendarIds) || !patch.calendarIds.every((id) => known.includes(id))) throw new Error('calendarIds must be ids of the known calendars');
    raw.calendarIds = patch.calendarIds;
  }
  if ('calendarIcs' in patch) {
    if (patch.calendarIcs === '' || patch.calendarIcs === null) delete raw.calendarIcs;
    else if (typeof patch.calendarIcs === 'string' && /^https:\/\/\S+$/.test(patch.calendarIcs.trim())) raw.calendarIcs = patch.calendarIcs.trim();
    else throw new Error('calendarIcs must be an https address, or empty to remove it');
  }
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(raw, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, path);
  chmodSync(path, 0o600);
  return raw;
}
