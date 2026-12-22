// The profile as a file the settings window edits: unlike profile(), it keeps `~` and unknown keys.
import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { DEFAULT_PROFILE, TICKET_SOURCES, parseProfile } from './profile.mjs';
import { PROFILE_FIELDS } from '../web/profile-fields.js';

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isEmpty = (value) => value === null || value === '' || (Array.isArray(value) && !value.length);
const isString = (value) => typeof value === 'string';

const CHECKS = {
  text: isString,
  number: Number.isInteger,
  path: isString,
  url: (v) => isString(v) && /^https?:\/\/\S+$/.test(v),
  list: (v) => Array.isArray(v) && v.every((x) => isString(x) && x),
  lines: (v) => Array.isArray(v) && v.every((x) => isString(x) && x),
  hosts: (v) => isString(v) || CHECKS.list(v),
  json: (v) => isObject(v) && isObject(v.list),
  map: (v) => isObject(v) && Object.values(v).every(isString),
  sections: (v) => isObject(v) && Object.values(v).every(isObject),
};

const fail = (code, message, key) => Object.assign(new Error(message), { code, key });
const badValue = (key) => fail('bad_value', `invalid value for ${key}`, key);

function readRaw(path) {
  let text;
  try { text = readFileSync(path, 'utf8'); } catch (err) {
    if (err.code === 'ENOENT') return { text: '', raw: {} };
    throw fail('unreadable_profile', err.message);
  }
  let raw;
  try { raw = JSON.parse(text); } catch (err) { throw fail('unreadable_profile', err.message); }
  if (!isObject(raw)) throw fail('unreadable_profile', 'the profile is not a JSON object');
  return { text, raw };
}

// install.sh leaves it beside a profile it has just created from the example; a save from the page removes it.
const welcomeMarker = (path) => join(dirname(path), 'welcome-pending');

export function readProfileView({ path, loaded, canRestart }) {
  let raw = {};
  let error = null;
  let needsRestart = false;
  try {
    const file = readRaw(path);
    raw = file.raw;
    needsRestart = JSON.stringify(parseProfile(file.text)) !== JSON.stringify(loaded);
  } catch (err) { error = err.message; }
  const fields = PROFILE_FIELDS.map((field) => {
    const value = raw[field.key] ?? null;
    const shown = { ...field, default: DEFAULT_PROFILE[field.key] ?? null, value };
    if (field.fields) shown.fields = field.fields.map((sub) => ({ ...sub, default: null, value: value?.[sub.key] ?? null }));
    return shown;
  });
  return { path, error, needsRestart, canRestart, isNew: !existsSync(path) || existsSync(welcomeMarker(path)), workspace: loaded?.workspace ?? null, fields };
}

function checked(field, value, key) {
  if (!CHECKS[field.type](value)) throw badValue(key);
  if (key === 'jira.site' && !value.startsWith('https:')) throw badValue(key);
  if (key === 'autoCompactWindow' && (value < 100_000 || value > 1_000_000)) throw badValue(key);
  if (key === 'ticketPrefixes' && !value.every((x) => /^[A-Z][A-Z0-9]*$/.test(x))) throw badValue(key);
  if (key === 'ticketSources' && !value.every((x) => TICKET_SOURCES.includes(x))) throw badValue(key);
  return value;
}

function applied(raw, key, value) {
  const field = PROFILE_FIELDS.find((f) => f.key === key);
  if (!field) throw badValue(key);
  const next = { ...raw };
  if (isEmpty(value)) delete next[key];
  else if (field.type !== 'object') next[key] = checked(field, value, key);
  else {
    if (!isObject(value)) throw badValue(key);
    const merged = isObject(raw[key]) ? { ...raw[key] } : {};
    for (const [subKey, subValue] of Object.entries(value)) {
      const sub = field.fields.find((f) => f.key === subKey);
      if (!sub) throw badValue(`${key}.${subKey}`);
      if (isEmpty(subValue)) delete merged[subKey];
      else merged[subKey] = checked(sub, subValue, `${key}.${subKey}`);
    }
    next[key] = merged;
  }
  return next;
}

const targetOf = (path) => { try { return realpathSync(path); } catch { return path; } };

export function writeProfile(values, { path }) {
  const next = Object.entries(values).reduce((raw, [key, value]) => applied(raw, key, value), readRaw(path).raw);
  const target = targetOf(path);
  mkdirSync(dirname(target), { recursive: true });
  const temp = `${target}.tmp`;
  writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  chmodSync(temp, 0o600);
  renameSync(temp, target);
}

// One addon's section of the profile: a null clears a key, an empty section goes.
export function writeAddonSection(id, values, { path }) {
  const { raw } = readRaw(path);
  const section = { ...(isObject(raw.addons?.[id]) ? raw.addons[id] : {}) };
  for (const [key, value] of Object.entries(values)) {
    if (value === null) delete section[key]; else section[key] = value;
  }
  const addons = { ...(isObject(raw.addons) ? raw.addons : {}) };
  if (Object.keys(section).length) addons[id] = section; else delete addons[id];
  const next = { ...raw };
  if (Object.keys(addons).length) next.addons = addons; else delete next.addons;
  const target = targetOf(path);
  mkdirSync(dirname(target), { recursive: true });
  const temp = `${target}.tmp`;
  writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  chmodSync(temp, 0o600);
  renameSync(temp, target);
}

const SERVICE = 'claudar.service';
const run = promisify(execFile);

export async function isMainService({ exec = run, pid = process.pid } = {}) {
  try {
    const { stdout } = await exec('systemctl', ['--user', 'show', SERVICE, '-p', 'MainPID', '--value']);
    return Number(stdout.trim()) === pid;
  } catch { return false; }
}

// Delayed so the answer leaves before systemd stops this process.
export function restartService() {
  setTimeout(() => execFile('systemctl', ['--user', 'restart', '--no-block', SERVICE], () => {}), 200);
}

// For what a session must not do by accident: it sends no Sec-Fetch-Mode.
export const pageOnly = (handler) => async (request) => (request.req.headers['sec-fetch-mode'] === 'cors' ? handler(request) : { status: 403, json: { code: 'page_only' } });

export function profileRoutes({ path, loaded, isService = isMainService, restart = restartService }) {
  const view = async () => readProfileView({ path, loaded, canRestart: await isService() });
  return {
    'GET /profile': async () => ({ json: await view() }),
    'POST /profile': pageOnly(async ({ body }) => {
      try {
        if (!isObject(body.values)) throw badValue('values');
        writeProfile(body.values, { path });
        rmSync(welcomeMarker(path), { force: true });
      } catch (err) {
        if (err.code === 'bad_value') return { status: 400, json: { code: err.code, key: err.key, message: err.message } };
        if (err.code === 'unreadable_profile') return { status: 409, json: { code: err.code, message: err.message } };
        throw err;
      }
      return { json: await view() };
    }),
    'POST /profile/restart': pageOnly(async () => {
      if (!(await isService())) return { status: 409, json: { code: 'not_a_service' } };
      restart();
      return { status: 202, json: {} };
    }),
  };
}
