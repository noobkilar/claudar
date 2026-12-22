import { desktopScreenshot } from './screenshot.mjs';

const LANGUAGE = /^[a-zA-Z -]{0,30}$/;
const languageOf = (value) => (typeof value === 'string' && LANGUAGE.test(value) ? value : '');

// Dictation and screenshots.
export function voiceRoutes({ dictation, openTrustTab }) {
  return {
    'POST /screenshot': async ({ body }) => {
      try {
        return { json: { data: (await desktopScreenshot({ isRegion: body?.isRegion === true })).toString('base64') } };
      } catch (err) {
        if (err.code === 'no_screenshot' && body?.isRegion === true) return { json: { isCancelled: true } };
        return { status: 501, json: { code: 'no_desktop_screenshot' } };
      }
    },
    'GET /dictation': async ({ url }) => ({ json: await dictation.status(languageOf(url.searchParams.get('language')), languageOf(url.searchParams.get('fallback'))) }),
    'POST /dictation/start': async ({ body }) => ({ json: await dictation.start(languageOf(body?.language), languageOf(body?.fallback)) }),
    'POST /dictation/peek': async () => ({ json: await dictation.peek() }),
    'POST /dictation/stop': async () => ({ json: await dictation.stop() }),
    'POST /dictation/trust': async () => { await openTrustTab(); return { json: { ok: true } }; },
  };
}
