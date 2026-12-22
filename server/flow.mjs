const TOP_FIELDS = ['version', 'merge', 'maxParallel', 'gates', 'roles'];
const TEXT_FIELDS = ['mission', 'role', 'skill'];
const GATE_FIELDS = ['by', 'in', 'per', 'needs', 'run', 'isBlocking', ...TEXT_FIELDS];
const BY = ['session', 'subagent', 'agent', 'command', 'developer', 'merge'];
const HOSTED_BY = ['subagent', 'agent', 'command'];
const MERGE_BY_STRICTNESS = ['auto', 'ask', 'never'];
const MAX_GATES = 100;
// A flow file is untrusted: an uncapped list of errors quoting it exhausts the memory.
const MAX_ERRORS = 20;
const MAX_QUOTE = 64;
const MAX_AGENT = 64;
// The trust card shows these whole: nothing may be approved unseen.
const MAX_TEXT = 500;
const MAX_TOUCHES = 20;
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
// An id ends up in a mission file name and in a claudar-gate command line.
const GATE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

const isText = (value) => typeof value === 'string';
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const quote = (text) => (text.length > MAX_QUOTE ? `${text.slice(0, MAX_QUOTE)}…` : text);
const unknownFields = (value, known) => Object.keys(value).filter((key) => !known.includes(key)).slice(0, MAX_ERRORS).map((key) => `unknown field "${quote(key)}"`);

export function validateFlow(flow) {
  return allErrors(flow).slice(0, MAX_ERRORS);
}

function allErrors(flow) {
  if (!isObject(flow)) return ['flow: must be an object'];
  const errors = unknownFields(flow, TOP_FIELDS).map((error) => `flow: ${error}`);
  if (flow.version !== 1) errors.push('flow: version must be 1');
  if ('merge' in flow && !MERGE_BY_STRICTNESS.includes(flow.merge)) errors.push(`flow: merge must be one of ${MERGE_BY_STRICTNESS.join(', ')}`);
  if ('maxParallel' in flow && !(Number.isInteger(flow.maxParallel) && flow.maxParallel > 0)) errors.push('flow: maxParallel must be a positive integer');
  if ('roles' in flow) errors.push(...rolesErrors(flow.roles));
  if (!isObject(flow.gates)) return [...errors, 'flow: gates must be an object'];
  if (Object.keys(flow.gates).length > MAX_GATES) return [...errors, `flow: no more than ${MAX_GATES} gates`];
  for (const [id, gate] of Object.entries(flow.gates)) {
    if (errors.length >= MAX_ERRORS) return errors;
    for (const error of gateErrors(id, gate, flow.gates)) errors.push(`gate "${quote(id)}": ${error}`);
  }
  const cycles = cycleErrors(flow.gates);
  return [...errors, ...(cycles.length ? cycles : stuckErrors(flow.gates))];
}

function rolesErrors(roles) {
  if (!isObject(roles)) return ['flow: roles must be an object'];
  return Object.entries(roles).flatMap(([name, role]) => roleErrors(role).map((error) => `role "${quote(name)}": ${error}`)).slice(0, MAX_ERRORS);
}

function roleErrors(role) {
  if (!isObject(role)) return ['must be an object'];
  const errors = unknownFields(role, ['agent', 'when']);
  errors.push(...agentErrors(role));
  if ('when' in role) {
    if (!Array.isArray(role.when)) errors.push('when must be a list');
    else for (const entry of role.when.slice(0, MAX_ERRORS)) errors.push(...whenErrors(entry));
  }
  return errors;
}

function agentErrors(entry) {
  const isValid = isText(entry.agent) && entry.agent.length >= 1 && entry.agent.length <= MAX_AGENT;
  return isValid ? [] : [`agent must be a string of 1 to ${MAX_AGENT} characters`];
}

function whenErrors(entry) {
  if (!isObject(entry)) return ['when: each entry must be an object'];
  const errors = unknownFields(entry, ['touches', 'agent']).map((error) => `when: ${error}`);
  errors.push(...agentErrors(entry).map((error) => `when: ${error}`));
  const globs = isText(entry.touches) ? [entry.touches] : entry.touches;
  const isValid = Array.isArray(globs) && globs.length > 0 && globs.length <= MAX_TOUCHES && globs.every((glob) => isText(glob) && glob.length <= MAX_TEXT);
  if (!isValid) errors.push(`when: touches must be a string or a list of 1 to ${MAX_TOUCHES} strings of ${MAX_TEXT} characters at most`);
  return errors;
}

function gateErrors(id, gate, gates) {
  if (id === 'integrate') return ['this id is reserved by the built-in integrate step'];
  if (!GATE_ID.test(id)) return ['an id holds 1 to 64 letters, digits, "-" and "_"'];
  if (!isObject(gate)) return ['must be an object'];
  const errors = unknownFields(gate, GATE_FIELDS);
  for (const key of TEXT_FIELDS) if (key in gate && typeof gate[key] !== 'string') errors.push(`${key} must be a string`);
  for (const key of ['run', ...TEXT_FIELDS]) {
    if (gate[key]?.length > MAX_TEXT) errors.push(`${key} must hold no more than ${MAX_TEXT} characters`);
    else if (typeof gate[key] === 'string' && INVISIBLE.test(gate[key])) errors.push(`${key} must hold no line break or invisible character`);
  }
  if ('per' in gate && !['lot', 'work'].includes(gate.per)) errors.push('per must be "lot" or "work"');
  if ('isBlocking' in gate && typeof gate.isBlocking !== 'boolean') errors.push('isBlocking must be a boolean');
  if ('run' in gate && gate.run !== null && typeof gate.run !== 'string') errors.push('run must be a command line or null');
  if ('needs' in gate) {
    if (!Array.isArray(gate.needs) || !gate.needs.every(isText)) errors.push('needs must be a list of gate ids');
    else {
      for (const need of gate.needs) {
        if (errors.length >= MAX_ERRORS) break;
        if (!Object.hasOwn(gates, need)) errors.push(`needs "${quote(need)}", which is not a gate`);
      }
    }
  }
  if (!BY.includes(gate.by)) return [...errors, `by must be one of ${BY.join(', ')}`];
  if (gate.by === 'command' && !('run' in gate)) errors.push('a command gate needs a run key');
  return [...errors, ...hostErrors(gate, gates)];
}

function hostErrors(gate, gates) {
  if (!HOSTED_BY.includes(gate.by)) return 'in' in gate ? [`a ${gate.by} gate takes no in`] : [];
  if (!('in' in gate)) return [`a ${gate.by} gate needs in, the session gate it runs inside`];
  if (!isText(gate.in)) return ['in must be a gate id'];
  const isSessionGate = Object.hasOwn(gates, gate.in) && gates[gate.in]?.by === 'session';
  return isSessionGate ? [] : [`in names "${quote(gate.in)}", which is not a session gate`];
}

function cycleErrors(gates) {
  const errors = [];
  const done = new Set();
  const path = [];
  const visit = (id) => {
    if (errors.length >= MAX_ERRORS || done.has(id) || !Object.hasOwn(gates, id)) return;
    if (path.includes(id)) {
      errors.push(`gate "${quote(id)}": needs cycle ${[...path.slice(path.indexOf(id)), id].map(quote).join(' -> ')}`);
      return;
    }
    path.push(id);
    needsOf(gates, id).forEach(visit);
    path.pop();
    done.add(id);
  };
  Object.keys(gates).forEach(visit);
  return errors;
}

const needsOf = (gates, id) => (Array.isArray(gates[id]?.needs) ? gates[id].needs.filter(isText) : []);

// A session gate never starts if what it waits for only runs once it, or a session waiting on it, has started.
function stuckErrors(gates) {
  const errors = [];
  for (const [id, gate] of Object.entries(gates)) {
    if (gate?.by !== 'session') continue;
    const awaited = new Set(needsOf(gates, id));
    for (const need of awaited) {
      const host = gates[need]?.in;
      if (host === id) {
        errors.push(`gate "${quote(id)}": waits for "${quote(need)}", which runs inside it`);
        break;
      }
      for (const next of [...needsOf(gates, need), ...(isText(host) ? needsOf(gates, host) : [])]) awaited.add(next);
    }
  }
  return errors;
}

// A malformed value is carried into the result so that validateFlow reports it.
export function mergeFlows(layers) {
  let merged = {};
  for (const { flow, isTrusted } of layers) {
    if (!isObject(flow)) return flow;
    const next = { ...merged, ...flow };
    for (const key of ['gates', 'roles']) if (key in flow) next[key] = mergeEntries(merged[key], flow[key]);
    if ('merge' in flow && !isTrusted) next.merge = stricterMerge('merge' in merged ? merged.merge : 'ask', flow.merge);
    merged = next;
  }
  return merged;
}

function mergeEntries(base = {}, over) {
  if (!isObject(base)) return base;
  if (!isObject(over)) return over;
  return Object.fromEntries(Object.entries({ ...base, ...over }).filter(([, entry]) => entry !== null));
}

function stricterMerge(current, wanted) {
  if (!MERGE_BY_STRICTNESS.includes(current)) return current;
  if (!MERGE_BY_STRICTNESS.includes(wanted)) return wanted;
  return MERGE_BY_STRICTNESS.indexOf(wanted) > MERGE_BY_STRICTNESS.indexOf(current) ? wanted : current;
}
