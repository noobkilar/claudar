import { homedir } from 'node:os';
import { join } from 'node:path';
import { removeQuestionHook } from '../server/question-hook.mjs';

const outcome = removeQuestionHook(join(process.env.CLAUDE_HOME || join(homedir(), '.claude'), 'settings.json'));
console.log(outcome);
process.exit(outcome === 'unreadable' ? 1 : 0);
