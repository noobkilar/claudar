import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardPrompts } from '../server/writer.mjs';

const RULE = '─'.repeat(30);
const EMPTY = `${RULE}\n❯ \u001b[2mTry "fix lint"\u001b[0m\n${RULE}\n`;
const DRAFT = `${RULE}\n❯ je tape un truc\n${RULE}\n`;
const MENU = 'Do you want to proceed?\n❯ 1. Yes\n  2. No\nEsc to cancel';

function fake(screen) {
  const sent = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const herdr = {
    read: async () => screen.value,
    prompt: async (pane, text) => {
      inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      sent.push([pane, text]);
      inFlight -= 1;
    },
  };
  return { herdr: guardPrompts(herdr), sent, max: () => maxInFlight };
}

test('a prompt is typed only into an empty prompt box, never onto a draft or a menu', async () => {
  const screen = { value: EMPTY };
  const { herdr, sent } = fake(screen);
  await herdr.prompt('w1:p1', 'bonjour');
  screen.value = DRAFT;
  await assert.rejects(herdr.prompt('w1:p1', 'ping'), { code: 'terminal_draft' });
  screen.value = MENU;
  await assert.rejects(herdr.prompt('w1:p1', '/compact'), { code: 'terminal_draft' });
  assert.deepEqual(sent, [['w1:p1', 'bonjour']]);
});

test('two writers on one pane go one after the other', async () => {
  const { herdr, sent, max } = fake({ value: EMPTY });
  await Promise.all([herdr.prompt('w1:p1', 'a'), herdr.prompt('w1:p1', 'b'), herdr.prompt('w1:p2', 'c')]);
  assert.equal(sent.filter(([p]) => p === 'w1:p1').map(([, t]) => t).join(''), 'ab');
  assert.ok(max() <= 2, 'one pane never has two prompts in flight');
});
