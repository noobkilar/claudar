// The addons installed apart: their page module is imported and handed this contract, nothing else.
export function addonEventBus() {
  const listeners = [];
  const run = (wanted, data) => {
    for (const l of listeners.filter(wanted)) {
      try { l.fn(data); } catch (err) { console.error(`addon ${l.id}`, err); }
    }
  };
  return {
    on: (id, event, fn) => { listeners.push({ id, event, fn }); },
    emit: (id, event, data) => run((l) => l.id === id && l.event === event, data),
    emitAll: (event, data) => run((l) => l.event === event, data),
  };
}

const importInstalled = (path) => import(path);

const SHELF = ['stats', 'advice', 'subagents', 'effects', 'tests', 'scripts', 'tasks', 'connectors', 'rules', 'skills'];
const shelfOf = ({ key }) => (SHELF.includes(key) ? SHELF.indexOf(key) : SHELF.length);
export const shelved = (addons) => [...addons].sort((a, b) => shelfOf(a) - shelfOf(b));

const hasModule = (a) => a.origin === 'installed';

// A module is imported at boot only: an addon added, removed or switched on since needs a reload.
export function needsReload(catalog, loaded) {
  const listed = catalog.addons.filter(hasModule);
  return loaded.some((x) => !listed.some((a) => a.id === x.key))
    || listed.some((a) => { const x = loaded.find((l) => l.key === a.id); return x ? x.wasSkipped && a.isOn && !a.error : a.isOn; });
}

const fetchDictionary = async (path) => { const res = await fetch(path); return res.ok ? res.json() : null; };

export async function loadInstalledAddons(catalog, { importer = importInstalled, context, fetchJson = fetchDictionary }) {
  const { el, call, bus, services } = context;
  const load = async (a) => {
    let made = null;
    let failure = a.error;
    const isLoaded = a.isOn && !a.error && Boolean(a.webPath);
    // Read even when the addon is off: its card still shows its description.
    if (a.i18nPath) services.addDictionary?.(await fetchJson(a.i18nPath).catch(() => null) ?? {});
    if (isLoaded) {
      try {
        const register = (await importer(a.webPath)).default;
        made = register({
          ...services,
          setBadge: (n) => services.setBadge?.(a.id, n),
          isOn: () => services.isOn?.(a.id) ?? true,
          autoTab: { sync: (isRunning) => services.syncAutoTab?.(a.id, isRunning), reopen: () => services.reopenAutoTab?.(a.id), has: () => services.hasAutoTab?.(a.id) ?? false },
          show: (sessionId) => services.show?.(a.id, sessionId),
          el,
          api: { get: (path) => call('GET', `/x/${a.id}${path}`), post: (path, body) => call('POST', `/x/${a.id}${path}`, body) },
          on: (event, fn) => bus.on(a.id, event, fn),
        });
      } catch (err) {
        failure = String(err?.message ?? err);
      }
    }
    // An addon may draw its own section, to carry attributes of its own.
    const shell = (content) => (content?.getAttribute?.('data-addon') === a.id ? content : el('section', { class: `addon addon-${a.id}`, 'data-addon': a.id }, content));
    const failed = (why) => shell(el('p', { class: 'muted' }, `En erreur : ${why}`));
    const safely = (fn, fallback) => (fn ? (...args) => { try { return fn(...args); } catch (err) { console.error(`addon ${a.id}`, err); return fallback; } } : undefined);
    return {
      key: a.id,
      label: a.name,
      desc: a.description ?? '',
      icon: a.icon ?? '',
      scope: a.scope,
      needs: Array.isArray(a.needs) && a.needs.length ? a.needs.join(', ') : undefined,
      wasSkipped: !isLoaded,
      error: failure ?? null,
      headControl: safely(made?.headControl, ''),
      menuItems: safely(made?.menuItems, []),
      topControl: safely(made?.topControl, null),
      linkFor: safely(made?.linkFor, null),
      sessionLine: safely(made?.sessionLine, null),
      coversNotice: safely(made?.coversNotice, false),
      isLive: Boolean(made?.live),
      render: () => {
        if (!made) return failed(failure ?? 'relance Claudar pour charger son module serveur');
        try { return shell(made.render()); } catch (err) { return failed(String(err?.message ?? err)); }
      },
    };
  };
  return Promise.all(catalog.addons.filter(hasModule).map(load));
}
