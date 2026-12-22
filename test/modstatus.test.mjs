import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modStatusLines, completeCut } from '../server/modstatus.mjs';

test('modStatusLines keeps the mods\' warning lines under the prompt box, nothing from the chat above it', () => {
  const screen = [
    '  ⚠ a warning Claude wrote in its reply',
    '────────────────',
    '❯ ',
    '────────────────',
    '  ⚠ layer-build: Setup en retard (1.32.101, dernier 1.32.107, 6 builds) : bash acme/scripts/setup.sh',
    '  Opus 5.5 · medium │ ctx 42% 166k/1M',
    '  ⏵⏵ auto mode on · 1 shell',
  ].join('\n');
  assert.deepEqual(modStatusLines(screen), [{ mod: 'layer-build', text: 'Setup en retard (1.32.101, dernier 1.32.107, 6 builds) : bash acme/scripts/setup.sh' }]);
  assert.deepEqual(modStatusLines('no prompt box here\n  ⚠ x: y'), []);
});

test('a notice the terminal cut inside one of the fixed endings is completed', () => {
  const endings = [' : tape /relaunch.', 'bash acme/scripts/setup.sh'];
  assert.equal(completeCut('6 builds) : bash acme/script…', endings), '6 builds) : bash acme/scripts/setup.sh');
  assert.equal(completeCut('something we do not kn…', endings), 'something we do not kn…');
  assert.equal(completeCut('nothing cut', endings), 'nothing cut');
});
