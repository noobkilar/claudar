import { test } from 'node:test';
import assert from 'node:assert/strict';

test('compileDictionary: exact entries, patterns with their parts translated, whitespace kept', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
  const { compileDictionary } = await import('../web/i18n.js');
  const t = compileDictionary({ 'Fermer': 'Close', 'Session lancée : {}': 'Session started: {}', '{} sur {}': '{} of {}', 'hier': 'yesterday' });
  assert.equal(t('Fermer'), 'Close');
  assert.equal(t('  Fermer '), '  Close ');
  assert.equal(t('Session lancée : Mon titre'), 'Session started: Mon titre');
  assert.equal(t('hier sur Fermer'), 'yesterday of Close');
  assert.equal(t('Inconnu'), 'Inconnu');
  assert.equal(t('42'), '42');
  const plural = compileDictionary({ '{} terminé{}': '{} finished{-}' });
  assert.equal(plural('3 terminés'), '3 finished');
});

test('the English dictionary covers every French string of the interface, and nothing else', async () => {
  const { interfaceStrings } = await import('../scripts/i18n-scan.mjs');
  const { EN_SCANNED: EN } = await import('../web/i18n-en.js');
  const found = interfaceStrings();
  const missing = [...found.keys()].filter((s) => !(s in EN));
  assert.deepEqual(missing.slice(0, 20), [], `${missing.length} strings have no English`);
  const stale = Object.keys(EN).filter((s) => !found.has(s));
  assert.deepEqual(stale.slice(0, 20), [], `${stale.length} entries are not in the code any more`);
  const untranslated = Object.entries(EN).filter(([fr, en]) => !en || (fr.match(/\{\}/g) ?? []).length !== (en.match(/\{-?\}/g) ?? []).length);
  assert.deepEqual(untranslated.slice(0, 10), []);
});


test('a long text is left alone, and a script or style is never translated', { timeout: 5000 }, async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
  const { compileDictionary, isTranslatable } = await import('../web/i18n.js');
  const t = compileDictionary({ '{} fichier{} non commité{}': '{} file{} uncommitted', 'Bonjour': 'Hello' });
  const long = ' fichier '.repeat(20000);
  assert.equal(t(long), long);
  assert.equal(t('Bonjour'), 'Hello');
  assert.equal(isTranslatable({ nodeName: 'SCRIPT' }), false);
  assert.equal(isTranslatable({ nodeName: 'STYLE' }), false);
  assert.equal(isTranslatable({ nodeName: 'DIV' }), true);
});

test('a copy button inside what Claude wrote is interface text, the rest is not', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
  const { isContentText } = await import('../web/i18n.js');
  const element = (...classes) => ({ closest: (selector) => (selector.split(', ').some((s) => classes.includes(s)) ? {} : null) });
  assert.equal(isContentText(element('.reply')), true);
  assert.equal(isContentText(element('.reply', '.code-copy')), false);
  assert.equal(isContentText(element('.tool-body', '.tb-copy')), false);
  assert.equal(isContentText(element('.topbar')), false);
});

test('the words the scan cannot see have their English', async () => {
  const { EN } = await import('../web/i18n-en.js');
  for (const word of ['Copier', 'Autres', 'Ignorer', 'Aucun transcript trouvé pour cette session.']) assert.ok(EN[word], word);
});
