import { isPromptEmpty } from './suggestion.mjs';

// Every prompt Claudar types into a pane goes through here: one at a time per pane, and never
// on top of text the developer left in the terminal's prompt, nor while a menu holds the screen.
export class TerminalDraftError extends Error {
  constructor(pane) {
    super(`the prompt of ${pane} is not empty`);
    this.code = 'terminal_draft';
    this.status = 409;
  }
}

export function guardPrompts(herdr) {
  const queues = new Map();
  const send = async (pane, text) => {
    if (!isPromptEmpty(await herdr.read(pane, { source: 'visible', format: 'ansi' }))) throw new TerminalDraftError(pane);
    return herdr.prompt(pane, text);
  };
  const prompt = (pane, text) => {
    const previous = queues.get(pane) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(() => send(pane, text));
    queues.set(pane, next);
    next.finally(() => { if (queues.get(pane) === next) queues.delete(pane); }).catch(() => {});
    return next;
  };
  return Object.assign(Object.create(herdr), { prompt, unguardedPrompt: herdr.prompt });
}
