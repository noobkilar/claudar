import { attachmentToken } from './format.js';

// What identifies a message sent from the composer. Attachment names repeat (« image.png »), so the text
// alone would take a draft holding a new image for the one already sent.
export const sentDraftKey = (value, attached = []) => (String(value).trim() ? [String(value).trim(), ...attached.map((a) => a.id ?? a.path)].join('\n') : '');

// A restored draft goes under what is already typed. Two attachments sharing a token would both expand to
// the first path on send, so the restored one takes a free token in its text.
export function mergeDraft(current, draft) {
  let { value } = draft;
  const attached = [...current.attached];
  for (const a of draft.attached ?? []) {
    const taken = attached.map((x) => x.token);
    const token = attachmentToken(a.token.slice(4, -1), taken);
    value = token === a.token ? value : value.split(a.token).join(token);
    attached.push({ ...a, token });
  }
  return { value: `${current.value.trim() ? `${current.value}\n` : ''}${value}`, attached };
}

// Several tabs share the drafts kept in the browser: a tab writes its own text back only while nobody
// else changed that draft since it last read or wrote it.
export function draftSync(storedAt) {
  let known;
  return {
    know: (at) => { known = at; },
    adopt: () => { known = storedAt(); },
    isCurrent: () => storedAt() === known,
  };
}
