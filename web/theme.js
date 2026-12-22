export const SEEDS = ['accent', 'background', 'text', 'success', 'error'];
export const VARIANTS = ['light', 'dark'];

const pair = (light, dark) => Object.fromEntries([light, dark].map((values, i) => [VARIANTS[i], Object.fromEntries(SEEDS.map((seed, j) => [seed, values[j]]))]));

// claudar's colours only prefill a custom theme: tokens.css stays the source of the default look.
export const BUILTIN_THEMES = [
  { id: 'claudar', name: 'Claudar', ...pair(['#ffcb00', '#ffffff', '#191919', '#34a853', '#a5000d'], ['#ffcb00', '#191919', '#e3e1df', '#70c82b', '#ffb4ab']) },
  { id: 'graphite', name: 'Graphite', ...pair(['#3f4a56', '#ffffff', '#1c1f23', '#2e7d4f', '#b3261e'], ['#a9b8c9', '#16181b', '#e4e6e9', '#7bc99a', '#ffb4ab']) },
  { id: 'nord', name: 'Nord', ...pair(['#5e81ac', '#eceff4', '#2e3440', '#4f7a3a', '#a3404b'], ['#88c0d0', '#2e3440', '#eceff4', '#a3be8c', '#e08a93']) },
  { id: 'solarized', name: 'Solarized', ...pair(['#b58900', '#fdf6e3', '#073642', '#5f7300', '#c4302b'], ['#b58900', '#002b36', '#eee8d5', '#859900', '#ff6e67']) },
  { id: 'dracula', name: 'Dracula', ...pair(['#7c3aed', '#fffbff', '#282a36', '#15803d', '#c0264b'], ['#bd93f9', '#282a36', '#f8f8f2', '#50fa7b', '#ff6e6e']) },
];

const codeVars = (bg, head, border, text, muted, kw, str, num, com) => ({ '--code-bg': bg, '--code-head': head, '--code-border': border, '--code-text': text, '--code-muted': muted, '--code-kw': kw, '--code-str': str, '--code-num': num, '--code-com': com });

export const CODE_PALETTES = [
  { id: 'night', name: 'Nuit', vars: {} },
  { id: 'dracula', name: 'Dracula', vars: codeVars('#282a36', '#21222c', '#44475a', '#f8f8f2', '#9aa3c7', '#ff79c6', '#f1fa8c', '#bd93f9', '#6272a4') },
  { id: 'light', name: 'Clair', vars: codeVars('#f6f8fa', '#eaeef2', '#d0d7de', '#1f2328', '#59636e', '#8250df', '#0a3069', '#953800', '#6e7781') },
];

// The message types that have a colour of their own, and the variable that carries it.
export const TYPE_VARS = {
  prompt: '--msg-you', reply: '--msg-reply',
  ...Object.fromEntries(['thinking', 'question', 'tool_shell', 'tool_edit', 'tool_read', 'tool_agent', 'tool_web', 'tool_mcp', 'tool_task', 'tool_other'].map((key) => [key, `--t-${key.replace('tool_', '')}`])),
};

const typeColours = (values) => Object.fromEntries(Object.keys(TYPE_VARS).map((key, i) => [key, values[i]]));
const messagePair = (light, dark) => ({ light: typeColours(light), dark: typeColours(dark) });

// In the order of TYPE_VARS. claudar overrides nothing: page.html stays the source of the default look.
export const MESSAGE_THEMES = [
  { id: 'claudar', name: 'Claudar', code: 'night', light: {}, dark: {} },
  { id: 'dracula', name: 'Dracula', code: 'dracula', ...messagePair(
    ['#7c3aed', '#282a36', '#15803d', '#0e7490', '#b45309', '#be185d', '#1d4ed8', '#6d28d9', '#8a6100', '#0f766e', '#475569', '#59636e'],
    ['#bd93f9', '#f8f8f2', '#50fa7b', '#8be9fd', '#ffb86c', '#ff79c6', '#8ab4ff', '#bd93f9', '#f1fa8c', '#5eead4', '#a4b1d6', '#c0c4d6']) },
  { id: 'nord', name: 'Nord', code: 'night', ...messagePair(
    ['#3b5f8a', '#2e3440', '#4f7a3a', '#2b6c7e', '#a4502f', '#8a4f7d', '#3b5f8a', '#6f5a96', '#80620f', '#2f6f6a', '#4c566a', '#5b6578'],
    ['#88c0d0', '#eceff4', '#a3be8c', '#8fbcbb', '#e0a089', '#c9a0c0', '#81a1c1', '#b48ead', '#ebcb8b', '#8fbcbb', '#aab4c8', '#d8dee9']) },
  { id: 'solarized', name: 'Solarized', code: 'light', ...messagePair(
    ['#1a6fa8', '#073642', '#5f7300', '#1c756f', '#b3420f', '#b02a6f', '#1a6fa8', '#5a5fb0', '#806000', '#1c756f', '#4f6369', '#586e75'],
    ['#4aa8e0', '#eee8d5', '#a2b626', '#3fc1b7', '#f07a43', '#ee6aa8', '#4aa8e0', '#9a9fe0', '#d3a61a', '#3fc1b7', '#93a1a1', '#aab5b5']) },
];

export const isColour = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const luminance = (hex) => {
  const [r, g, b] = channels(hex).map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export function contrastRatio(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const mix = (from, to, share) => {
  const target = channels(to);
  return `#${channels(from).map((c, i) => Math.round(c + (target[i] - c) * share).toString(16).padStart(2, '0')).join('')}`;
};

const readableOn = (colour) => (contrastRatio(colour, '#000000') >= contrastRatio(colour, '#ffffff') ? '#000000' : '#ffffff');

export function deriveTokens({ accent, background, text, success, error }) {
  const tint = (share) => mix(background, text, share);
  const onAccent = readableOn(accent);
  const muted = tint(0.75);
  const successContainer = mix(background, success, 0.3);
  const errorContainer = mix(background, error, 0.2);
  const tokens = {};
  const set = (value, ...names) => { for (const name of names) tokens[`--${name}`] = value; };
  set(accent, 'tertiary', 'tertiary-container', 'primary-variant', 'primary-variant-container');
  set(onAccent, 'on-tertiary', 'on-tertiary-container', 'on-primary-variant', 'on-primary-variant-container');
  set(mix(background, accent, 0.45), 'highlight');
  set(text, 'on-highlight', 'primary', 'on-surface', 'on-background', 'on-secondary-container', 'on-primary-container', 'inverse-surface');
  set(background, 'background', 'surface', 'surface-bright', 'surface-container-lowest', 'on-primary', 'on-secondary', 'inverse-on-surface');
  set(tint(0.03), 'surface-container-low', 'surface-low');
  set(tint(0.05), 'surface-container');
  set(tint(0.07), 'surface-container-high', 'surface-high');
  set(tint(0.08), 'surface-dim', 'surface-variant');
  set(tint(0.12), 'surface-container-highest', 'primary-container', 'secondary-container');
  set(muted, 'muted', 'on-surface-variant', 'secondary', 'surface-tint');
  set(text, 'secondary-hover');
  set(tint(0.55), 'outline');
  set(tint(0.18), 'outline-variant');
  set(success, 'success', 'theme-ok');
  set(successContainer, 'success-container');
  set(readableOn(success), 'on-success');
  set(readableOn(successContainer), 'on-success-container');
  set(error, 'error', 'error-container', 'theme-bad');
  set(readableOn(error), 'on-error', 'on-error-container');
  set(errorContainer, 'error-90');
  set(readableOn(errorContainer), 'on-error-90');
  return tokens;
}

const hasSeeds = (theme) => VARIANTS.every((v) => SEEDS.every((seed) => isColour(theme?.[v]?.[seed])));

export function themeOf(theme) {
  const all = [...BUILTIN_THEMES, ...(theme?.custom ?? []).filter(hasSeeds)];
  return all.find((t) => t.id === theme?.selected) ?? BUILTIN_THEMES[0];
}

const colouredTypes = (values) => Object.entries(values ?? {}).filter(([key, value]) => Object.hasOwn(TYPE_VARS, key) && isColour(value));

export function messageThemeOf(theme) {
  return [...MESSAGE_THEMES, ...(theme?.messageCustom ?? [])].find((t) => t.id === theme?.messageTheme) ?? MESSAGE_THEMES[0];
}

// A theme saved before message themes holds `messages` and `code`: they become a custom one.
export function migrateTheme(raw) {
  if (!raw) return raw;
  const { messages, code, ...theme } = raw;
  if (theme.messageTheme) return theme;
  const light = Object.fromEntries(colouredTypes(messages?.light));
  const dark = Object.fromEntries(colouredTypes(messages?.dark));
  const isCustomised = Object.keys({ ...light, ...dark }).length > 0 || CODE_PALETTES.some((p) => p.id === code && p.id !== 'night');
  if (!isCustomised) return { ...theme, messageTheme: 'claudar', messageCustom: theme.messageCustom ?? [] };
  const mine = { id: 'messages-1', name: 'Mes couleurs', code: code ?? 'night', light, dark };
  return { ...theme, messageTheme: mine.id, messageCustom: [mine] };
}

const typeVarsOf = (values) => Object.fromEntries(colouredTypes(values).flatMap(([key, value]) => (key === 'prompt'
  ? [[TYPE_VARS[key], value], ['--msg-you-text', readableOn(value)]]
  : [[TYPE_VARS[key], value]])));

export function themeCss(raw) {
  const theme = migrateTheme(raw);
  const chosen = themeOf(theme);
  const messageTheme = messageThemeOf(theme);
  const code = CODE_PALETTES.find((p) => p.id === messageTheme.code)?.vars ?? {};
  return VARIANTS.map((variant) => {
    const vars = {
      ...(chosen.id === 'claudar' ? {} : deriveTokens(chosen[variant])),
      ...code,
      ...typeVarsOf(messageTheme[variant]),
    };
    const body = Object.entries(vars).map(([name, value]) => `${name}:${value}`).join(';');
    return body && `:root[data-theme="${variant}"]{${body}}`;
  }).join('');
}

const THEME_CSS_KEY = 'claudar-theme-css';

export function applyTheme(theme) {
  const css = themeCss(theme);
  let style = document.getElementById('theme');
  if (!style) {
    style = document.createElement('style');
    style.id = 'theme';
    document.head.append(style);
  }
  style.textContent = css;
  try { localStorage.setItem(THEME_CSS_KEY, css); } catch {}
}
