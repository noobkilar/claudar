// Remote Control has no "off" argument: a second /remote-control opens a panel whose first
// option disconnects. The panel is read before any key is sent, so a changed layout fails
// instead of selecting something else.
export function keysToDisconnect(screen) {
  const all = screen.split('\n');
  const header = all.findLastIndex((l) => l.trim() === 'Remote Control');
  if (header < 0) return null;
  const options = all.slice(header + 1).filter((l) => /^\s{2,}\S/.test(l) && !/^(Remote Control|This session|↑)/.test(l.trim()));
  const target = options.findIndex((l) => l.includes('Disconnect this session'));
  const cursor = options.findIndex((l) => l.trim().startsWith('❯'));
  if (target < 0 || cursor < target) return null;
  return [...Array(cursor - target).fill('Up'), 'Enter'];
}

export async function setRemote(herdr, pane, isOn, { pollMs = 300, tries = 10 } = {}) {
  await herdr.prompt(pane, '/remote-control');
  if (isOn) return;
  for (let i = 0; i < tries; i += 1) {
    await new Promise((r) => setTimeout(r, pollMs));
    const keys = keysToDisconnect(await herdr.read(pane, { source: 'visible' }));
    if (keys) return herdr.sendKeys(pane, keys);
  }
  await herdr.sendKeys(pane, ['Escape']);
  throw new Error('Remote Control panel not found');
}
