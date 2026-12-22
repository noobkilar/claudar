// The page is served as localhost:3020 so a framed dev page is the same site. Browser storage is
// per origin: a window still on 127.0.0.1 hands its storage to the server and follows to localhost,
// which takes it back once and reloads so every module reads it.
const CARRY_DONE_KEY = 'claudar:carried';

async function carryStorage() {
  const headers = { 'content-type': 'application/json', 'x-claudar-secret': window.CLAUDAR_SECRET };
  if (location.hostname === '127.0.0.1') {
    const items = {};
    try { for (let i = 0; i < localStorage.length; i += 1) { const k = localStorage.key(i); items[k] = localStorage.getItem(k); } } catch {}
    // The side panel's frame has partitioned, empty storage: it follows without handing anything over.
    const isEmbedded = new URLSearchParams(location.search).has('embed');
    if (!isEmbedded && Object.keys(items).length) try { await fetch('/ui-carry', { method: 'POST', headers, body: JSON.stringify({ items }) }); } catch {}
    location.replace(`http://localhost:${location.port}${location.pathname}${location.search}${location.hash}`);
    return;
  }
  try { if (localStorage.getItem(CARRY_DONE_KEY)) return; } catch { return; }
  let items = {};
  try { const res = await fetch('/ui-carry', { headers }); if (res.ok) items = await res.json(); } catch { return; }
  // Nothing handed over yet (the old window has not reloaded): ask again at the next load.
  if (!Object.keys(items).length) return;
  const missing = Object.entries(items).filter(([k]) => localStorage.getItem(k) == null);
  for (const [k, v] of missing) localStorage.setItem(k, v);
  localStorage.setItem(CARRY_DONE_KEY, new Date().toISOString());
  if (missing.length) location.reload();
}
carryStorage();
