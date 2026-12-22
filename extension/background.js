chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// A claude.ai artifact's title needs the login, which only this browser has: when an artifact tab
// finishes loading, its title goes to Claudar, which keeps it only for a board already in its list.
const ARTIFACT = /^https:\/\/claude\.ai\/(?:code\/)?artifact\//;
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status !== 'complete' || !ARTIFACT.test(tab.url ?? '') || !tab.title) return;
  fetch('http://127.0.0.1:3020/boards/title', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: tab.url, title: tab.title }),
  }).catch(() => {});
});
