import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TOUR_STEPS, tourStepNow, whenReady } from '../web/tour.js';

const page = readFileSync(new URL('../web/page.html', import.meta.url), 'utf8');
const toolsStart = page.indexOf('class="topbar-tools"');
const headerMenu = page.slice(toolsStart, page.indexOf('</header>', toolsStart));
const VIEW_OF = { '.space-act.is-add': 'sessions', '#menu': 'sessions', '#conv-head': 'chat', '#conversation': 'chat', '#composer': 'chat', '#phone-addons .dock-tabs': 'addons' };
const ALWAYS_DRAWN = ['#limits', '#phone-nav'];

test('on a narrow window every step of the tour opens what holds the part it shows', () => {
  for (const step of TOUR_STEPS.filter((s) => s.selector).map((s) => tourStepNow(s, true))) {
    if (ALWAYS_DRAWN.includes(step.selector)) continue;
    if (headerMenu.includes(`id="${step.selector.slice(1)}"`)) assert.equal(step.inHeaderMenu, true, step.selector);
    else assert.equal(step.view, VIEW_OF[step.selector], step.selector);
  }
});

test('a wide window keeps the docks as the targets of their steps', () => {
  const shown = TOUR_STEPS.map((s) => tourStepNow(s, false).selector).filter((s) => s?.startsWith('.dock'));
  assert.deepEqual(shown, ['.dock-bottom', '.dock-right']);
});

test('a tour resumed after a reload waits for the page to be filled, and not for ever', async () => {
  let asked = 0;
  await whenReady(() => (asked += 1) === 3, { timeoutMs: 1000, stepMs: 1 });
  assert.equal(asked, 3);
  await whenReady(() => false, { timeoutMs: 5, stepMs: 1 });
});
