// A sub-session's pending question, read from its transcript and answered through its menu.
import { parseMenu, currentTabOf, answer, StaleMenuError } from './blocked.mjs';

const MAX_TEXT = 1000;
// A newline would submit halfway, an escape would cancel the question.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

export function pendingQuestionOf(entries) {
  const at = entries.findLastIndex((e) => e.kind === 'question');
  if (at < 0) return null;
  const { toolUseId, questions } = entries[at];
  const isClosed = entries.slice(at + 1).some((e) => (e.kind === 'answer' && e.toolUseId === toolUseId) || (e.kind === 'tool_result' && e.id === toolUseId));
  return isClosed ? null : { toolUseId, questions };
}

const refused = (why) => Object.assign(new Error(why), { code: 'answers' });

function answerOf({ options, multiSelect }, { choices, text } = {}) {
  if ((choices === undefined) === (text === undefined)) throw refused('give either choices or text');
  if (text !== undefined) {
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT || CONTROL.test(text)) throw refused(`text: one line of 1 to ${MAX_TEXT} characters`);
    return { text, textIndex: options.length + 1, multiSelect };
  }
  const isListed = Array.isArray(choices) && choices.length > 0 && choices.every((n) => Number.isInteger(n) && n >= 1 && n <= options.length);
  // A repeated digit would untick its box.
  if (!isListed || new Set(choices).size !== choices.length || (!multiSelect && choices.length > 1)) throw refused(`choices: ${multiSelect ? 'distinct numbers' : 'one number'} from 1 to ${options.length}`);
  return { indexes: choices, multiSelect };
}

export function answersFor({ questions }, raw) {
  if (!Array.isArray(raw) || raw.length !== questions.length) throw refused(`expected ${questions.length} answers`);
  return questions.map((q, i) => answerOf(q, raw[i] ?? {}));
}

export const createQuestionAnswerer = ({ herdr, pauseMs }) => async (pane, question, answers) => {
  const menu = parseMenu(await herdr.read(pane, { source: 'visible' }));
  const texts = question.questions.map((q) => q.text);
  if (menu?.kind !== 'question' || currentTabOf(menu, texts) < 0) throw new StaleMenuError();
  await answer({ herdr, pane, shown: { fingerprint: menu.fingerprint }, answers, questions: texts, pauseMs, keepsTerminalInput: true });
};
