import { api } from './api.js';

// What makes the page slow to answer, measured in the window actually in use: long animation
// frames with the scripts that filled them, and key presses or clicks slow to paint. Sent to the
// server every 20 s when there is something, so a lag can be traced to a function.
const perfFrames = [];
const perfEvents = [];
const PERF_FLUSH_MS = 20_000;

const perfTargetOf = (node) => (node?.tagName ? `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}${node.classList?.length ? `.${[...node.classList].slice(0, 3).join('.')}` : ''}` : null);

// The --app window has no tab strip nor address bar: only its title bar sits above the page.
export const isAppWindow = () => window.outerHeight - window.innerHeight < 60 && window.outerWidth - window.innerWidth < 24;

const perfFps = () => new Promise((resolve) => {
  let frames = 0;
  const started = performance.now();
  const tick = (now) => (now - started < 1000 ? (frames++, requestAnimationFrame(tick)) : resolve(frames));
  requestAnimationFrame(tick);
});

export function watchPerformance() {
  const supported = PerformanceObserver.supportedEntryTypes ?? [];
  if (supported.includes('long-animation-frame')) {
    new PerformanceObserver((list) => {
      for (const f of list.getEntries()) {
        if (f.duration < 100) continue;
        perfFrames.push({
          at: Date.now(), duration: Math.round(f.duration), blocking: Math.round(f.blockingDuration ?? 0),
          render: Math.round(f.renderStart ? f.startTime + f.duration - f.renderStart : 0),
          styleLayout: Math.round(f.styleAndLayoutStart ? f.startTime + f.duration - f.styleAndLayoutStart : 0),
          scripts: (f.scripts ?? []).map((s) => ({ invoker: s.invoker, fn: s.sourceFunctionName, src: String(s.sourceURL ?? '').slice(-60), at: s.sourceCharPosition, duration: Math.round(s.duration), forcedLayout: Math.round(s.forcedStyleAndLayoutDuration ?? 0) })).slice(0, 8),
        });
      }
    }).observe({ type: 'long-animation-frame', buffered: true });
  }
  if (supported.includes('event')) {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        perfEvents.push({ at: Date.now(), name: e.name, target: perfTargetOf(e.target), duration: Math.round(e.duration), delay: Math.round(e.processingStart - e.startTime), processing: Math.round(e.processingEnd - e.processingStart) });
      }
    }).observe({ type: 'event', durationThreshold: 64, buffered: true });
  }
  setInterval(async () => {
    if (!perfFrames.length && !perfEvents.length) return;
    const frames = perfFrames.splice(0);
    const events = perfEvents.splice(0);
    const fps = document.hidden ? null : await perfFps();
    api.perf({ frames, events, fps, nodes: document.getElementsByTagName('*').length, isApp: isAppWindow(), isHidden: document.hidden, size: [window.innerWidth, window.innerHeight], scale: window.devicePixelRatio });
  }, PERF_FLUSH_MS);
}
