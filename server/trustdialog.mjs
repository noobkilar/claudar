const TITLE = /^\s*Trust this (?:folder|repository)\?\s*$/;

export function parseTrustDialog(text) {
  if (typeof text !== 'string') return null;
  const lines = text.split('\n');
  const titleAt = lines.findIndex((line) => TITLE.test(line));
  if (titleAt < 0) return null;
  const dialog = lines.slice(titleAt);
  if (!dialog.some((line) => /^\s*❯ No, exit\s*$/.test(line))) return null;
  if (!dialog.some((line) => /enter to confirm/.test(line))) return null;

  const body = lines.slice(titleAt + 1).map((line) => line.replace(/^\s*│?\s?/, '').trim());
  const start = body.findIndex(Boolean);
  const parts = [];
  for (const line of body.slice(start < 0 ? body.length : start)) {
    if (!line || line.startsWith('Opened from ')) break;
    parts.push(line);
  }
  const path = parts.join('');
  return path ? { path, yesKey: 'Down' } : null;
}
