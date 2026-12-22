const LOT_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const LOT_FIELDS = ['id', 'repo', 'needs', 'touches'];
const MAX_LOTS = 8;
const MAX_TOUCHES = 20;
const MAX_NEEDS = 8;
const MAX_GLOB = 200;
// A lots.json is untrusted: an uncapped list of errors quoting it exhausts the memory.
const MAX_ERRORS = 20;
const MAX_QUOTE = 64;
const WILDCARD = /[*?[\]{}]/;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const quote = (text) => (String(text).length > MAX_QUOTE ? `${String(text).slice(0, MAX_QUOTE)}…` : String(text));

export function validateLots(value, { repo, isFile }) {
  if (!Array.isArray(value)) return { lots: [], errors: ['lots: must be a list'] };
  if (value.length < 1 || value.length > MAX_LOTS) return { lots: [], errors: [`lots: must hold 1 to ${MAX_LOTS} lots`] };
  const errors = [];
  const ids = new Set();
  for (const [index, entry] of value.entries()) {
    const name = isObject(entry) && typeof entry.id === 'string' ? entry.id : `#${index + 1}`;
    for (const error of lotErrors(entry, name, ids, repo, isFile)) errors.push(`lot "${quote(name)}": ${error}`);
    if (isObject(entry) && typeof entry.id === 'string') ids.add(entry.id);
    if (errors.length >= MAX_ERRORS) return { lots: [], errors: errors.slice(0, MAX_ERRORS) };
  }
  if (!errors.length) errors.push(...needsErrors(value));
  return { lots: errors.length ? [] : value, errors };
}

function lotErrors(entry, name, seen, repo, isFile) {
  if (!isObject(entry)) return ['must be an object'];
  const errors = Object.keys(entry).filter((key) => !LOT_FIELDS.includes(key)).map((key) => `unknown field "${quote(key)}"`);
  if (typeof entry.id !== 'string' || !LOT_ID.test(entry.id) || entry.id === 'fix') errors.push('id must be 1 to 32 lowercase letters, digits or "-", and not "fix"');
  else if (seen.has(entry.id)) errors.push('id is used twice');
  if (typeof entry.repo !== 'string') errors.push('repo must be a string');
  else if (entry.repo !== repo) errors.push('repo: another repo is not supported yet');
  if (!Array.isArray(entry.needs) || !entry.needs.every((need) => typeof need === 'string')) errors.push('needs must be a list of lot ids');
  else if (entry.needs.length > MAX_NEEDS) errors.push(`needs must hold no more than ${MAX_NEEDS} lot ids`);
  errors.push(...touchesErrors(entry.touches));
  if (!errors.length && !isFile(entry.id)) errors.push(`lots/${entry.id}.md is missing`);
  return errors;
}

function touchesErrors(touches) {
  if (!Array.isArray(touches) || touches.length < 1 || touches.length > MAX_TOUCHES) return [`touches must hold 1 to ${MAX_TOUCHES} globs`];
  const errors = [];
  for (const glob of touches) {
    if (typeof glob !== 'string' || !glob) errors.push('touches must hold non-empty strings');
    else if (glob.length > MAX_GLOB) errors.push(`touches: a glob holds no more than ${MAX_GLOB} characters`);
    else if (glob.startsWith('/')) errors.push(`touches: "${quote(glob)}" is absolute`);
    else if (glob.split('/').includes('..')) errors.push(`touches: "${quote(glob)}" holds ".."`);
  }
  return [...new Set(errors)];
}

function needsErrors(lots) {
  const byId = new Map(lots.map((entry) => [entry.id, entry]));
  const errors = [];
  for (const entry of lots) {
    for (const need of entry.needs) {
      if (errors.length >= MAX_ERRORS) return errors;
      if (need === entry.id) errors.push(`lot "${entry.id}": needs itself`);
      else if (!byId.has(need)) errors.push(`lot "${entry.id}": needs "${quote(need)}", which is not a lot`);
    }
  }
  if (errors.length) return errors.slice(0, MAX_ERRORS);
  const state = new Map();
  const visit = (id, path) => {
    if (state.get(id) === 'done') return null;
    if (state.get(id) === 'open') return `lot "${path[0]}": needs cycle ${[...path.slice(path.indexOf(id)), id].join(' -> ')}`;
    state.set(id, 'open');
    for (const need of byId.get(id).needs) {
      const cycle = visit(need, [...path, id]);
      if (cycle) return cycle;
    }
    state.set(id, 'done');
    return null;
  };
  for (const entry of lots) {
    const cycle = visit(entry.id, []);
    if (cycle) return [cycle];
  }
  return [];
}

const literalSegments = (glob) => {
  const segments = glob.split('/').filter((segment) => segment && segment !== '.');
  const wildcard = segments.findIndex((segment) => WILDCARD.test(segment));
  return wildcard === -1 ? segments : segments.slice(0, wildcard);
};

const isPrefix = (short, long) => short.every((segment, index) => segment === long[index]);

export function touchesOverlap(first, second) {
  return first.some((a) => second.some((b) => {
    const [x, y] = [literalSegments(a), literalSegments(b)];
    return isPrefix(x, y) || isPrefix(y, x);
  }));
}

export const instanceKey = (gate, lot) => `${gate}@${lot}`;

export function parseInstanceKey(key) {
  const at = key.indexOf('@');
  return at === -1 ? { gate: key, lot: null } : { gate: key.slice(0, at), lot: key.slice(at + 1) };
}

export function readyLots({ lots, passed, running, maxParallel }) {
  const limit = Number.isInteger(maxParallel) && maxParallel > 0 ? maxParallel : 1;
  const picked = [];
  const busy = (entry) => [...running, ...picked].map((id) => lots.find((other) => other.id === id)).filter(Boolean);
  for (const entry of lots) {
    if (running.length + picked.length >= limit) break;
    if (passed.has(entry.id) || running.includes(entry.id)) continue;
    if (!entry.needs.every((need) => passed.has(need))) continue;
    if (busy(entry).some((other) => touchesOverlap(entry.touches, other.touches))) continue;
    picked.push(entry.id);
  }
  return picked;
}

export function withIntegrate(flow) {
  const gates = Object.fromEntries(Object.entries(flow.gates).map(([id, gate]) => [
    id,
    Array.isArray(gate.needs) && gate.needs.includes('build') ? { ...gate, needs: [...gate.needs, 'integrate'] } : gate,
  ]));
  return { ...flow, gates: { ...gates, integrate: { by: 'integrate', per: 'work', needs: ['build'] } } };
}

export function withoutIntegrate(flow) {
  const { integrate, ...gates } = flow.gates;
  return { ...flow, gates: Object.fromEntries(Object.entries(gates).map(([id, gate]) => [
    id,
    Array.isArray(gate.needs) && gate.needs.includes('integrate') ? { ...gate, needs: gate.needs.filter((need) => need !== 'integrate') } : gate,
  ])) };
}
