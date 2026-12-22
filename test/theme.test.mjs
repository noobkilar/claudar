import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_THEMES, CODE_PALETTES, MESSAGE_THEMES, TYPE_VARS, contrastRatio, deriveTokens, migrateTheme, themeCss, themeOf } from '../web/theme.js';

const seeds = { accent: '#ffe47f', background: '#ffffff', text: '#191919', success: '#15803d', error: '#a5000d' };
const block = (css, mode) => css.match(new RegExp(`:root\\[data-theme="${mode}"\\]\\{([^}]*)\\}`))?.[1] ?? '';

test('the default theme adds no CSS', () => {
  assert.equal(themeCss(undefined), '');
  assert.equal(themeCss({}), '');
  assert.equal(themeCss({ selected: 'claudar', messageTheme: 'claudar', messageCustom: [] }), '');
});

test('five built-ins and three code palettes', () => {
  assert.deepEqual(BUILTIN_THEMES.map((t) => t.id), ['claudar', 'graphite', 'nord', 'solarized', 'dracula']);
  assert.deepEqual(CODE_PALETTES.map((p) => p.id), ['night', 'dracula', 'light']);
});

test('an unknown selected theme falls back to claudar', () => {
  assert.equal(themeOf({ selected: 'custom-9', custom: [] }).id, 'claudar');
});

test('text on the accent is black on a pale accent, white on a dark one', () => {
  assert.equal(deriveTokens(seeds)['--on-tertiary'], '#000000');
  assert.equal(deriveTokens({ ...seeds, accent: '#201f1f' })['--on-tertiary'], '#ffffff');
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21);
});

test('each built-in but claudar sets both variants', () => {
  for (const theme of BUILTIN_THEMES.slice(1)) {
    const css = themeCss({ selected: theme.id });
    for (const mode of ['light', 'dark']) {
      for (const name of ['--background', '--on-surface', '--tertiary', '--theme-ok', '--theme-bad']) assert.match(block(css, mode), new RegExp(`${name}:#[0-9a-f]{6}`), `${theme.id} ${mode} ${name}`);
    }
  }
});

test('a custom theme is applied from its five colours', () => {
  const css = themeCss({ selected: 'custom-1', custom: [{ id: 'custom-1', name: 'Mine', light: seeds, dark: { ...seeds, background: '#101010' } }] });
  assert.match(block(css, 'light'), /--background:#ffffff/);
  assert.match(block(css, 'dark'), /--background:#101010/);
});

const mine = (extra = {}) => ({ messageTheme: 'messages-1', messageCustom: [{ id: 'messages-1', name: 'Mine', code: 'night', light: {}, dark: {}, ...extra }] });

test('a message colour override sets only its own variable', () => {
  assert.equal(themeCss(mine({ dark: { thinking: '#123456' } })), ':root[data-theme="dark"]{--t-thinking:#123456}');
  assert.equal(themeCss(mine({ light: { tool_shell: '#123456' } })), ':root[data-theme="light"]{--t-shell:#123456}');
});

test('your own bubble colour brings a readable text colour with it', () => {
  assert.equal(themeCss(mine({ light: { prompt: '#000000' } })), ':root[data-theme="light"]{--msg-you:#000000;--msg-you-text:#ffffff}');
  assert.equal(themeCss(mine({ dark: { reply: '#123456' } })), ':root[data-theme="dark"]{--msg-reply:#123456}');
});

test('a code palette sets only code variables', () => {
  for (const code of ['dracula', 'light']) {
    const names = themeCss(mine({ code })).match(/--[\w-]+(?=:)/g);
    assert.ok(names.length && names.every((n) => n.startsWith('--code-')), code);
  }
});

test('what is not a colour or a known type never reaches the CSS', () => {
  const hostile = 'red}body{display:none';
  assert.equal(themeCss(mine({ dark: { thinking: hostile, prompt: hostile, nope: '#123456' } })), '');
  assert.equal(themeCss({ selected: 'custom-1', custom: [{ id: 'custom-1', name: 'x', light: { ...seeds, accent: hostile }, dark: seeds }] }), '');
});

const old = { selected: 'claudar', code: 'dracula', messages: { light: { thinking: '#112233' }, dark: {} } };

test('saved colours become a selected custom message theme, once', () => {
  const next = migrateTheme(old);
  assert.equal(next.messageTheme, 'messages-1');
  assert.deepEqual(next.messageCustom, [{ id: 'messages-1', name: 'Mes couleurs', code: 'dracula', light: { thinking: '#112233' }, dark: {} }]);
  assert.equal('messages' in next || 'code' in next, false);
  assert.deepEqual(migrateTheme(next), next);
  assert.match(themeCss(old), /--t-thinking:#112233/);
});

test('nothing to keep, nothing created', () => {
  const next = migrateTheme({ code: 'night', messages: { light: {}, dark: {} } });
  assert.equal(next.messageTheme, 'claudar');
  assert.deepEqual(next.messageCustom, []);
});

test('each built-in message theme but claudar colours both variants readably', () => {
  assert.deepEqual(MESSAGE_THEMES.map((t) => t.id), ['claudar', 'dracula', 'nord', 'solarized']);
  for (const theme of MESSAGE_THEMES.slice(1)) {
    for (const [variant, background] of [['light', '#ffffff'], ['dark', '#191919']]) {
      assert.deepEqual(Object.keys(theme[variant]).sort(), Object.keys(TYPE_VARS).sort(), theme.id);
      for (const [type, colour] of Object.entries(theme[variant])) assert.ok(contrastRatio(colour, background) >= 4.5, `${theme.id} ${variant} ${type}`);
    }
  }
});

const { cleanTheme } = await import('../server/theme.mjs');
const { createServer } = await import('../server/http.mjs');

test('cleanTheme keeps only what the page can use', () => {
  const custom = (id, extra = {}) => ({ id, name: 'n'.repeat(60), light: seeds, dark: seeds, ...extra });
  const clean = cleanTheme({
    selected: 'gone', messageTheme: 'gone',
    custom: [custom('custom-1'), custom('<x>'), custom('custom-2', { dark: { ...seeds, text: 'red' } }), ...Array.from({ length: 30 }, (_, i) => custom(`custom-${i + 3}`))],
    messageCustom: [{ id: 'messages-2', name: 'x'.repeat(50), code: 'zz', light: { thinking: '#123456', nope: '#123456' }, dark: { question: 'red' } }, { id: '<x>' }],
  });
  assert.equal(clean.selected, 'claudar');
  assert.equal(clean.messageTheme, 'claudar');
  assert.equal(clean.custom.length, 20);
  assert.equal(clean.custom[0].name.length, 40);
  assert.deepEqual(clean.custom.map((t) => t.id).slice(0, 2), ['custom-1', 'custom-3']);
  assert.deepEqual(clean.messageCustom, [{ id: 'messages-2', name: 'x'.repeat(40), code: 'night', light: { thinking: '#123456' }, dark: {} }]);
});

test('the theme is saved and served back', async (t) => {
  const state = { secret: 's'.repeat(64), selected: null, addons: [], keepAlive: {} };
  let saved = 0;
  const hub = Object.assign(new (await import('node:events')).EventEmitter(), { rows: () => ({ attended: [], unattended: [], total: {}, herdrUp: true }), session: () => null, sessionByPane: () => null });
  const server = createServer({ hub, herdr: {}, state, saveState: () => { saved += 1; }, pageHtml: () => '', port: 0, extensionId: 'abc' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  server.claudarPort = server.address().port;
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.claudarPort}`;
  const headers = { 'content-type': 'application/json', 'x-claudar-secret': state.secret, origin: url };
  const post = await fetch(`${url}/theme`, { method: 'POST', headers, body: JSON.stringify({ theme: { selected: 'nord', messageTheme: 'dracula' } }) });
  assert.equal(post.status, 204);
  assert.equal(saved, 1);
  const { theme } = await (await fetch(`${url}/state`, { headers })).json();
  assert.deepEqual([theme.selected, theme.messageTheme], ['nord', 'dracula']);
});

test('a theme with a blank name gets the default one', () => {
  assert.equal(cleanTheme({ custom: [{ id: 'custom-1', name: '   ', light: seeds, dark: seeds }] }).custom[0].name, 'Mon thème');
});
