import { touchesOverlap } from './flowlots.mjs';

const FALLBACK = 'general-purpose';
const asList = (touches) => (Array.isArray(touches) ? touches : [touches]);

export function rolesOf(flow, lot, known) {
  const notes = [];
  const resolve = (role) => {
    const wanted = flow?.roles?.[role];
    if (!wanted) return FALLBACK;
    const agent = (wanted.when ?? []).find((entry) => touchesOverlap(asList(entry.touches), lot.touches))?.agent ?? wanted.agent;
    if (known.includes(agent)) return agent;
    notes.push(`${role}: agent "${agent}" does not exist, using ${FALLBACK}`);
    return FALLBACK;
  };
  return { implementer: resolve('implementer'), reviewer: resolve('reviewer'), notes };
}
