import { writeAddonSection, pageOnly } from './profile-edit.mjs';

export const SETTING_TYPES = ['text', 'url', 'number', 'boolean', 'choice'];
const KEY = /^[a-z][A-Za-z0-9]{0,30}$/;

const CHECKS = {
  text: (v) => typeof v === 'string',
  url: (v) => typeof v === 'string' && /^https?:\/\/\S+$/.test(v),
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  boolean: (v) => typeof v === 'boolean',
  choice: (v, setting) => setting.options.includes(v),
};
const isValid = (setting, value) => CHECKS[setting.type](value, setting);

// What a manifest's `settings` must hold; null when it is fine or absent.
export function settingsProblem(settings) {
  if (settings === undefined) return null;
  if (!Array.isArray(settings)) return 'settings is not a list';
  const seen = new Set();
  for (const s of settings) {
    if (!s || typeof s !== 'object') return 'a setting is not an object';
    if (!KEY.test(s.key ?? '')) return `setting key « ${s.key} » is not a camelCase name`;
    if (seen.has(s.key)) return `setting « ${s.key} » is declared twice`;
    seen.add(s.key);
    if (typeof s.label !== 'string' || !s.label) return `setting « ${s.key} » has no label`;
    if (!SETTING_TYPES.includes(s.type)) return `setting « ${s.key} » has an unknown type (${SETTING_TYPES.join(', ')})`;
    if (s.type === 'choice' && !(Array.isArray(s.options) && s.options.length && s.options.every((o) => typeof o === 'string'))) return `setting « ${s.key} » needs options`;
    if (s.help !== undefined && typeof s.help !== 'string') return `setting « ${s.key} » has a help that is not a text`;
    if (s.default !== undefined && !isValid(s, s.default)) return `setting « ${s.key} » has a default of the wrong type`;
  }
  return null;
}

// Each declared setting with the value the developer saved for it, null when none.
export const settingsView = (manifest, saved = {}) =>
  (manifest.settings ?? []).map((s) => ({ ...s, value: saved[s.key] ?? null }));

const badValue = (key) => Object.assign(new Error(`invalid value for ${key}`), { code: 'bad_value', key });

// The values of a save, checked against the declaration; null clears a key.
export function valuesFrom(manifest, body) {
  const out = {};
  for (const [key, value] of Object.entries(body ?? {})) {
    const setting = (manifest.settings ?? []).find((s) => s.key === key);
    if (!setting || (value !== null && !isValid(setting, value))) throw badValue(key);
    out[key] = value;
  }
  return out;
}

export function addonSettingsRoutes({ installed, profileFile, savedOf, reload, forgetProfile }) {
  const manifestOf = (id) => installed().find((a) => a.id === id)?.manifest ?? null;
  const shown = (id, manifest) => ({ json: { settings: settingsView(manifest, savedOf(id)) } });
  return {
    'GET /addons/settings': async ({ url }) => {
      const id = String(url.searchParams.get('id') ?? '');
      const manifest = manifestOf(id);
      return manifest ? shown(id, manifest) : { status: 404, json: { code: 'unknown_addon' } };
    },
    'POST /addons/settings': pageOnly(async ({ body }) => {
      const id = String(body?.id ?? '');
      const manifest = manifestOf(id);
      if (!manifest) return { status: 404, json: { code: 'unknown_addon' } };
      let values;
      try { values = valuesFrom(manifest, body.values); } catch (err) {
        return { status: 400, json: { code: err.code, key: err.key } };
      }
      writeAddonSection(id, values, { path: profileFile });
      forgetProfile();
      await reload(id);
      return shown(id, manifest);
    }),
  };
}
