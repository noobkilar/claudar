import { S, api, toast } from './api.js';

export const RELAUNCH_HINT = 'Ferme la session et la rouvre, conversation gardée, avec la couche Claude à jour';
export const CHILD_WORKING_HINT = 'Une sous-session travaille : la relance attend la fin de son tour';

export async function relaunch(sessionId) {
  const res = await api.relaunch(sessionId).catch(() => null);
  toast(res?.ok ? 'Relance demandée : la session se ferme et se rouvre une fois au repos.' : `Impossible de relancer cette session : ${res?.data?.message ?? 'Claudar ne répond pas'}`);
}

// The selected session comes back in another pane: the page stays on it.
export function followRelaunched({ sessionId, pane }) {
  if (sessionId === S.selected) S.followStarted?.({ ok: true, data: { pane } });
}
