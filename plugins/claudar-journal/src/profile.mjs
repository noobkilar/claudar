// Claudar's profile (~/.config/claudar/profile.json, CLAUDAR_PROFILE): the plugin reads its own
// keys and is installed without the cockpit, so it shares no module with it.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const profilePath = () => process.env.CLAUDAR_PROFILE || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'claudar', 'profile.json');

export function readProfile(path = profilePath()) {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) ?? {};
  } catch {
    return {};
  }
}

export function forgeSettings(path = profilePath()) {
  const raw = readProfile(path);
  return { gitlab: raw.gitlab?.host, github: raw.github?.host };
}
