import { oneLine } from './flowmission.mjs';

const LOG_MAX = 100;
const QUESTIONS_MAX = 20;
const TEXT_CHARS = 200;
const OUTCOMES = ['pass', 'fail', 'held', 'skip', 'retry', 'stop', 'cut'];
const ANSWERERS = ['orchestrator', 'developer'];

const lineOf = (text) => oneLine(text).slice(0, TEXT_CHARS);

export function logged(work, { gate, lot, outcome, text }, at) {
  if (!OUTCOMES.includes(outcome)) throw new Error(`outcome is one of ${OUTCOMES.join(', ')}`);
  const entry = { at, gate, ...(lot && { lot }), outcome, ...(text !== undefined && { text: lineOf(text) }) };
  work.log = [...(work.log ?? []), entry].slice(-LOG_MAX);
}

export function questioned(work, { gate, text }, at) {
  work.questions = [...(work.questions ?? []), { at, gate, text: lineOf(text), answeredBy: null }].slice(-QUESTIONS_MAX);
}

export function answeredQuestion(work, gate, answeredBy) {
  if (!ANSWERERS.includes(answeredBy)) throw new Error(`answeredBy is one of ${ANSWERERS.join(', ')}`);
  const open = (work.questions ?? []).findLast((q) => q.gate === gate && q.answeredBy === null);
  if (open) open.answeredBy = answeredBy;
  return Boolean(open);
}
