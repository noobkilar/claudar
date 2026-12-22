const MAX_SESSIONS = 500;

// A session loads the Claudar layer when it opens. Which addons' rules and skills it got is what the
// layer held when Claudar first saw it; an addon switched on since is not active in it until it relaunches.
export function createAddonSync({ state, save, activeIds }) {
  const known = (state.sessionAddons ??= {});
  return {
    see(sessionId) {
      if (known[sessionId]) return;
      known[sessionId] = activeIds();
      for (const old of Object.keys(known).slice(0, Math.max(0, Object.keys(known).length - MAX_SESSIONS))) delete known[old];
      save();
    },
    inactiveOf(sessionId) {
      const had = known[sessionId];
      return had ? activeIds().filter((id) => !had.includes(id)) : [];
    },
  };
}
