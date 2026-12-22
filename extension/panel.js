// Claudar asks for a claude.ai artifact: claude.ai cannot be framed, so it opens in a tab of this
// window, beside the panel, reusing the tab that already shows it.
const ARTIFACT = /^https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9_-]+/;
const CLAUDAR = ['http://localhost:3020', 'http://127.0.0.1:3020'];
const frame = document.querySelector('iframe');

window.addEventListener('message', async (event) => {
  const { type, url } = event.data ?? {};
  if (event.source !== frame.contentWindow || !CLAUDAR.includes(event.origin)) return;
  if (type !== 'claudar:open-board' || typeof url !== 'string' || !ARTIFACT.test(url)) return;
  const tabs = await chrome.tabs.query({ currentWindow: true, url: 'https://claude.ai/*' });
  const open = tabs.find((tab) => tab.url === url);
  if (open) await chrome.tabs.update(open.id, { active: true });
  else await chrome.tabs.create({ url, active: true });
});
