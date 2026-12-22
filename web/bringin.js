import { S, api, toast } from './api.js';
import { uiConfirm } from './ui.js';

// Started without Claudar's launcher (herdr restored it, or it was typed): no autocompact, no layer.
export async function bringIn(row) {
  if (!(await uiConfirm({ title: 'Fermer cette session et la rouvrir dans Claudar ? Elle reprend là où elle en est, avec l’autocompact, ses rules et ses skills.', confirm: 'Fermer et rouvrir' }))) return;
  const res = await api.resume(row.sessionId, false, true);
  if (!res.ok) return toast(res.data?.code === 'busy' ? 'La session travaille : attends qu’elle soit au repos.' : res.data?.message || 'Impossible de rouvrir cette session.');
  S.followStarted?.(res);
  toast('Session rouverte dans Claudar.');
}

export const OUTSIDE_HINT = 'Lancée hors de Claudar : pas d’autocompact, ni rules ni skills de Claudar. Clique pour la rouvrir dans Claudar.';
