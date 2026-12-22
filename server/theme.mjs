import { BUILTIN_THEMES, CODE_PALETTES, MESSAGE_THEMES, TYPE_VARS, VARIANTS, SEEDS, isColour, migrateTheme } from '../web/theme.js';

const MAX_CUSTOM = 20;
const MAX_NAME_LENGTH = 40;

const nameOf = (raw) => String(raw.name ?? '').trim().slice(0, MAX_NAME_LENGTH) || 'Mon thème';

const seedsOf = (raw) => (SEEDS.every((seed) => isColour(raw?.[seed])) ? Object.fromEntries(SEEDS.map((seed) => [seed, raw[seed]])) : null);

function customOf(raw) {
  const light = seedsOf(raw?.light);
  const dark = seedsOf(raw?.dark);
  if (!light || !dark || !/^custom-\d+$/.test(raw.id)) return null;
  return { id: raw.id, name: nameOf(raw), light, dark };
}

const typeColoursOf = (raw) => Object.fromEntries(Object.entries(raw ?? {}).filter(([key, value]) => Object.hasOwn(TYPE_VARS, key) && isColour(value)));

function messageCustomOf(raw) {
  if (!/^messages-\d+$/.test(raw?.id)) return null;
  const code = CODE_PALETTES.some((p) => p.id === raw.code) ? raw.code : 'night';
  return { id: raw.id, name: nameOf(raw), code, ...Object.fromEntries(VARIANTS.map((v) => [v, typeColoursOf(raw[v])])) };
}

const cleanList = (list, clean) => (Array.isArray(list) ? list : []).map(clean).filter(Boolean).slice(0, MAX_CUSTOM);
const selectedOf = (id, themes) => (themes.some((t) => t.id === id) ? id : 'claudar');

export function cleanTheme(raw) {
  const theme = migrateTheme(raw);
  const custom = cleanList(theme?.custom, customOf);
  const messageCustom = cleanList(theme?.messageCustom, messageCustomOf);
  return {
    selected: selectedOf(theme?.selected, [...BUILTIN_THEMES, ...custom]), custom,
    messageTheme: selectedOf(theme?.messageTheme, [...MESSAGE_THEMES, ...messageCustom]), messageCustom,
  };
}
