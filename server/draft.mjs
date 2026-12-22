import { draftOf } from './suggestion.mjs';

const CLEAR_ATTEMPTS = 2;
const REDRAW_MS = 400;

// Acts on text left in a pane's prompt box, only while it is still the text the developer was shown.
export async function resolveDraft({ herdr, pane, action, expected, wait = () => new Promise((r) => setTimeout(r, REDRAW_MS)) }) {
  const read = async () => draftOf(await herdr.read(pane, { source: 'visible', format: 'ansi' }));
  let draft = await read();
  if (!draft || draft !== expected) return 'changed';
  if (action === 'send') {
    await herdr.sendKeys(pane, ['Enter']);
    return 'done';
  }
  // Double Escape empties the box; an open command menu takes the first. On an empty box it would open the rewind menu.
  for (let attempt = 0; attempt < CLEAR_ATTEMPTS && draft; attempt += 1) {
    await herdr.sendKeys(pane, ['Escape', 'Escape']);
    await wait();
    draft = await read();
  }
  return draft ? 'kept' : 'done';
}
