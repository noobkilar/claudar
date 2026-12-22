import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeFlows, validateFlow } from './flow.mjs';

const SHIPPED_PATH = fileURLToPath(new URL('../flows/default.json', import.meta.url));
const MAX_SIZE_BYTES = 256 * 1024;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function loadFlow({ repo, repoDir, configDir, profile, trusted = {} }) {
  let errors = [];
  const shipped = readLayer(SHIPPED_PATH, errors);
  const developer = readLayer(join(configDir, 'flow.json'), errors);
  const project = readLayer(join(repoDir, '.claudar', 'flow.json'), errors);
  const context = readProfileLayer(repo, configDir, profile, errors);

  const isApproved = Boolean(project?.flow) && trusted[project.path] === project.hash;
  // Whoever wrote the repo may not loosen the merge policy, even once approved.
  const all = [shipped, developer, project && { ...project, isTrusted: false }, context].filter((layer) => layer?.flow);
  const applied = all.filter((layer) => isApproved || layer.path !== project?.path);
  const effective = checkLayers(applied);
  errors = errors.concat(effective.errors);

  let untrusted = null;
  if (project?.flow && !isApproved) {
    const proposed = checkLayers(all);
    if (proposed.errors.length) errors = errors.concat(proposed.errors.filter((error) => !effective.errors.includes(error)));
    else untrusted = describeChange(project, effective.flow, proposed.flow);
  }

  return {
    flow: effective.flow,
    hasOwnLayer: Boolean(developer || project || context),
    untrusted,
    errors,
    unset: commandsUnset(effective.flow),
    removed: [...new Set(applied.flatMap((layer) => gateIds(layer.flow)))].filter((id) => !gateIds(effective.flow).includes(id)),
    ignoredMerge: ignoredMergeOf(project?.flow, effective.flow),
  };
}

// What one file gives once laid over the shipped flow.
export function fileErrors(path) {
  const errors = [];
  const layer = readLayer(path, errors);
  if (!layer) return [`${path}: not found`];
  return layer.flow ? checkLayers([readLayer(SHIPPED_PATH, errors), layer]).errors : errors;
}

// Null when there is no file; a layer without flow is a file that is there and faulty.
function readLayer(path, errors) {
  const faulty = (why) => {
    errors.push(`${path}: ${why}`);
    return { path };
  };
  let bytes;
  try {
    // A pipe or a device would block or never end.
    const stats = statSync(path);
    if (!stats.isFile()) return faulty('not a file');
    if (stats.size > MAX_SIZE_BYTES) return faulty(`larger than ${MAX_SIZE_BYTES} bytes`);
    bytes = readFileSync(path);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    return faulty(`unreadable (${error.code})`);
  }
  let flow;
  try {
    flow = JSON.parse(bytes.toString('utf8'));
  } catch {
    // The parser's message quotes the file, which a symlink may point anywhere.
    return faulty('not valid JSON');
  }
  if (!isObject(flow)) return faulty('must be a JSON object');
  return { path, flow, hash: createHash('sha256').update(bytes).digest('hex'), isTrusted: true };
}

function readProfileLayer(repo, configDir, profile, errors) {
  const flows = profile?.flows;
  if (flows === null || flows === undefined) return null;
  if (!isObject(flows)) {
    errors.push('profile: flows must map repo folder names to a file');
    return null;
  }
  if (!Object.hasOwn(flows, repo)) return null;
  const folder = resolve(configDir, 'flows');
  const name = flows[repo];
  const path = typeof name === 'string' ? resolve(folder, name) : null;
  if (!path?.startsWith(folder + sep)) {
    errors.push(`profile: flows["${repo}"] must name a file in ${folder}`);
    return {};
  }
  const layer = readLayer(path, errors);
  if (!layer) errors.push(`${path}: named by the profile's flows, not found`);
  return layer ?? {};
}

// Each error names the first layer at which it appeared.
function checkLayers(layers) {
  const sources = new Map();
  layers.forEach((layer, index) => {
    for (const error of validateFlow(mergeFlows(layers.slice(0, index + 1)))) {
      if (!sources.has(error)) sources.set(error, layer.path);
    }
  });
  const flow = mergeFlows(layers);
  return { flow, errors: validateFlow(flow).map((error) => `${sources.get(error)}: ${error}`) };
}

const gateIds = (flow) => (isObject(flow.gates) ? Object.keys(flow.gates) : []);

function describeChange({ path, hash }, current, proposed) {
  const ids = gateIds(proposed);
  return {
    path,
    hash,
    gates: ids.map((id) => describeGate(id, proposed.gates[id])),
    removed: gateIds(current).filter((id) => !ids.includes(id)),
  };
}

// Quoted so that a ";" in a command cannot pass for another part of the card.
function describeGate(id, gate) {
  const texts = ['run', 'skill', 'role', 'mission'].filter((key) => typeof gate[key] === 'string');
  return [
    `${id}: by ${gate.by}`,
    gate.needs?.length && `needs ${[...new Set(gate.needs)].join(', ')}`,
    gate.in && `in ${gate.in}`,
    gate.isBlocking === false && 'not blocking',
    ...texts.map((key) => `${key} ${JSON.stringify(gate[key])}`),
  ].filter(Boolean).join('; ');
}

// What a repo file asked for when the merge policy kept something stricter.
function ignoredMergeOf(projectFlow, flow) {
  const asked = projectFlow?.merge;
  return typeof asked === 'string' && asked !== flow.merge ? asked : null;
}

function commandsUnset(flow) {
  return gateIds(flow).filter((id) => {
    const gate = flow.gates[id];
    return gate?.by === 'command' && !(typeof gate.run === 'string' && gate.run.trim());
  });
}
