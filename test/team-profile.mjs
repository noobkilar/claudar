// Tests written against a fully configured team's values run under this profile, on the server and in the page.
import { readFileSync } from 'node:fs';
import { useProfile, publicProfile } from '../server/profile.mjs';
import { setProfile } from '../web/format.js';

const team = JSON.parse(readFileSync(new URL('./fixtures/team-profile.json', import.meta.url), 'utf8'));
useProfile({ ...team, worktreeRoots: ['/home/dev/work/acme', '/home/dev/work/infra'] });
setProfile(publicProfile());
