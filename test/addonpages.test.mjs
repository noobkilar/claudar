import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addonFacts } from '../web/format.js';

test('the facts of an addon list what it touches, where it sits and what it needs, and skip the empty rows', () => {
  assert.deepEqual(addonFacts({ gives: { rules: ['rules/api.md'], skills: ['api'], bin: ['claudar-api'] }, hasWeb: true, needs: ['git', 'gh'] }), [
    ['Affecte', ['règle api.md', 'skill claudar:api', 'commande claudar-api']],
    ['Se place', ['onglet du panneau']],
    ['Demande', ['git', 'gh']],
  ]);
  assert.deepEqual(addonFacts({ gives: { rules: [], skills: [], bin: [] }, needs: 'git, ' }), [['Demande', ['git']]]);
  assert.deepEqual(addonFacts(null), []);
});
