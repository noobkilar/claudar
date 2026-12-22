export const BUILTIN = ['subagents', 'tests', 'scripts', 'tasks'];
export const OPTIONAL = {
  journal: { isDefaultOn: true, isOnWhenNew: true },
};

export const initialSwitches = ({ isExisting }) => Object.fromEntries(Object.entries(OPTIONAL).map(([id, a]) => [id, isExisting || a.isDefaultOn]));

export function createCatalog({ state, save, installed = () => [], exists = () => false, onChange = () => {}, leftOut = () => [] }) {
  state.addonSwitches ??= {};
  const installedOf = (id) => installed().find((a) => a.id === id);
  const isOn = (id) => BUILTIN.includes(id) || (Object.hasOwn(state.addonSwitches, id) ? state.addonSwitches[id] : Boolean(installedOf(id)));
  const listed = (id, origin, rest) => ({ id, origin, isOn: isOn(id), name: null, description: null, version: null, scope: null, icon: null, source: null, needs: [], gives: { rules: [], skills: [], bin: [] }, hasSettings: false, webPath: null, i18nPath: null, error: null, ...(leftOut().includes(id) && { isOverRuleBudget: true }), ...rest });
  const describe = ({ id, manifest, source, error }) => listed(id, 'installed', {
    name: manifest?.name ?? id,
    description: manifest?.description ?? null,
    version: manifest?.version ?? null,
    scope: manifest?.scope ?? null,
    icon: manifest?.icon ?? null,
    source: source ?? null,
    needs: manifest?.needs ?? [],
    gives: { rules: manifest?.rules ?? [], skills: (manifest?.skills ?? []).map((path) => path.split('/').pop()), bin: (manifest?.bin ?? []).map((path) => path.split('/').pop()) },
    hasSettings: Boolean(manifest?.settings?.length),
    webPath: manifest && !error ? `/x/${id}/${manifest.web}` : null,
    i18nPath: manifest?.i18n && !error ? `/x/${id}/${manifest.i18n}` : null,
    error: error ?? null,
  });

  return {
    isOn,
    list: () => ({
      addons: [
        ...BUILTIN.map((id) => listed(id, 'builtin')),
        ...Object.keys(OPTIONAL).map((id) => listed(id, 'optional')),
        ...installed().map(describe),
      ],
    }),
    switch(id, isWanted) {
      if (BUILTIN.includes(id)) return 'builtin';
      if (!Object.hasOwn(OPTIONAL, id) && !installedOf(id) && !exists(id)) return 'unknown';
      state.addonSwitches[id] = isWanted;
      save(state);
      onChange(id, isWanted);
      return 'ok';
    },
  };
}
