// What is open and where, kept in this browser so a refresh comes back to the same screen. The
// layout, the selected session and the display choices live on the server; this is the rest.
const UI_KEY = 'claudar:ui';

function readUi() {
  try { return JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') ?? {}; } catch { return {}; }
}

export function recallUi(key, fallback = null) {
  return readUi()[key] ?? fallback;
}

export function rememberUi(key, value) {
  try {
    const ui = readUi();
    if (value == null) delete ui[key]; else ui[key] = value;
    localStorage.setItem(UI_KEY, JSON.stringify(ui));
  } catch {}
}

// A dialog kept across a reload: its state is remembered while it is open and forgotten when it
// closes. Returns the function that records what changes in it.
export function keepUiWhileOpen(dialog, key, value) {
  rememberUi(key, value);
  dialog.addEventListener('close', () => rememberUi(key, null), { once: true });
  return (fields) => { const now = recallUi(key); if (now) rememberUi(key, { ...now, ...fields }); };
}
