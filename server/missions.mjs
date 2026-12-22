import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { shellQuote } from './master.mjs';
import { profile } from './profile.mjs';

// Claude Code 2.1.348 applies it on a --resume too. Variadic: it goes last on the command line.
export const REPORT_LAUNCH_ARGS = ['--allowedTools', shellQuote('Bash(claudar-report:*)')];

const RESEARCH_TOOLS = ['Read', 'Write', 'Bash', 'Skill', 'ToolSearch', 'WebSearch', 'WebFetch', 'Agent', 'AskUserQuestion', 'SendMessage', 'ListAgents'];
const BUILD_TOOLS = ['Read', 'Edit', 'Write', 'Bash', 'Skill', 'ToolSearch', 'Agent', 'Monitor', 'TaskStop', 'AskUserQuestion', 'SendMessage', 'ListAgents'];

export const MISSIONS = {
  research: { tools: RESEARCH_TOOLS },
  plan: { tools: [...RESEARCH_TOOLS, 'Edit'] },
  build: { tools: BUILD_TOOLS, hasAgents: true },
  check: { tools: BUILD_TOOLS, hasAgents: true },
  full: { tools: null },
};

export const MISSION_AGENTS = {
  'claudar-implementer': {
    description: 'Implements one task of a plan.',
    prompt: "Do the task as written. Follow the repository's CLAUDE.md. Write the test first, then commit. Report in under 15 lines.",
    tools: ['Read', 'Edit', 'Write', 'Bash'],
  },
  'claudar-reviewer': {
    description: 'Reviews a diff against its task.',
    prompt: 'Judge the diff against the task and the rules. Report each finding with its file and line. Change nothing.',
    tools: ['Read', 'Bash'],
  },
};

const RULE_FILE = /^[\w.-]+\.md$/;
const isText = (value) => typeof value === 'string' && value !== '';

function listOf(value, isValid, key) {
  if (value == null) return [];
  const kept = Array.isArray(value) ? value.filter(isValid) : [];
  if (!Array.isArray(value) || kept.length < value.length) console.warn(`claudar: profile ${key} has entries that are ignored`);
  return kept;
}

function objectOf(value, key) {
  if (value == null) return null;
  if (typeof value === 'object' && !Array.isArray(value)) return value;
  console.warn(`claudar: profile ${key} is not an object and is ignored`);
  return null;
}

// Claude Code's skillOverrides ignores a plugin's skill.
const isPluginSkill = (name) => name.includes(':');

function warnUnused(conf, skills) {
  for (const name of Object.keys(conf)) {
    if (!MISSIONS[name]?.tools) console.warn(`claudar: profile missions.${name} is not a mission that leaves anything out`);
  }
  if (skills.some(isPluginSkill)) console.warn('claudar: a plugin skill in skillsOff stays on');
}

function settingsOf({ mission, hasConnectors, conf, home }) {
  const rules = listOf(conf?.excludedRules, (name) => isText(name) && RULE_FILE.test(name), `missions.${mission}.excludedRules`);
  const skills = listOf(conf?.skillsOff, isText, `missions.${mission}.skillsOff`);
  return {
    ...(!hasConnectors && { disableClaudeAiConnectors: true }),
    ...(rules.length && { claudeMdExcludes: rules.map((name) => join(home, '.claude', 'rules', name)) }),
    ...(skills.length && { skillOverrides: Object.fromEntries(skills.map((name) => [name, 'off'])) }),
  };
}

// The files are written at each call: the runtime directory is emptied at reboot.
export function missionArgs({ mission, hasConnectors = false, dir, conf = profile().missions, home = homedir() }) {
  const tools = Object.hasOwn(MISSIONS, mission) ? MISSIONS[mission].tools : null;
  if (!tools) return REPORT_LAUNCH_ARGS;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const write = (name, value) => {
    const path = join(dir, name);
    writeFileSync(path, JSON.stringify(value), { mode: 0o600 });
    return shellQuote(path);
  };
  const missions = objectOf(conf, 'missions') ?? {};
  const own = objectOf(missions[mission], `missions.${mission}`);
  warnUnused(missions, Array.isArray(own?.skillsOff) ? own.skillsOff.filter(isText) : []);
  const settings = write(`mission-${mission}${hasConnectors ? '-connectors' : ''}.json`, settingsOf({ mission, hasConnectors, conf: own, home }));
  // The agents are read back by the shell, as the orchestrator's: typed in full they would pass the line's limit.
  const agents = MISSIONS[mission].hasAgents ? ['--agents', `"$(cat ${write('mission-agents.json', MISSION_AGENTS)})"`] : [];
  return ['--settings', settings, '--tools', shellQuote(tools.join(',')), ...agents, ...REPORT_LAUNCH_ARGS];
}
