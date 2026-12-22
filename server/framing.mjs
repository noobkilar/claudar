// Whether a page may be shown in a frame of Claudar: used by the boards and by the Browser addon.
// Whether a page lets another site show it in a frame. A CSP frame-ancestors that names Claudar's
// origin, or *, allows it; 'self' or 'none' alone refuses.
export function framingOf(headers, { port = Number(process.env.CLAUDAR_PORT || 3020) } = {}) {
  const get = (name) => (typeof headers?.get === 'function' ? headers.get(name) : headers?.[name]) ?? '';
  if (/\b(deny|sameorigin)\b/i.test(get('x-frame-options'))) return false;
  const ancestors = /(?:^|;)\s*frame-ancestors\s+([^;]*)/i.exec(get('content-security-policy'))?.[1];
  if (ancestors === undefined) return true;
  const sources = ancestors.trim().split(/\s+/);
  const own = new RegExp(`^https?://(localhost|127\\.0\\.0\\.1)(:${port}|:\\*)?$`);
  return sources.some((s) => s === '*' || own.test(s));
}

// Claudar's page allows frames from localhost and 127.0.0.1 only (frame-src in server/http.mjs).
export const isLocalPage = (url) => { try { return ['localhost', '127.0.0.1'].includes(new URL(url).hostname); } catch { return false; } };
