import { profile } from '../profile.mjs';

// The steps a session started from a ticket follows; a profile replaces them ({key} is the ticket).
export const DEFAULT_TICKET_STEPS = [
  'Lis le ticket en entier (description, commentaires, liens, parent).',
  'Trouve le code touché et un plan ou une spec existante sur le ticket.',
  'Crée une branche pour le ticket, jamais sur la branche principale.',
  'Montre-moi ensuite le plan avant d’écrire du code.',
];

// Whoever wrote the ticket must not be able to add lines of their own to the prompt.
const oneLine = (text, max) => String(text ?? '').replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, max);

// Starting from a ticket asks for nothing else: the session works out the rest on its own.
export function ticketStartPrompt(ticket, steps = profile().ticketStartSteps ?? DEFAULT_TICKET_STEPS) {
  const type = ticket.source === 'jira' ? oneLine(ticket.type, 40) : '';
  return [
    `On commence ${ticket.key} : ${oneLine(ticket.title, 300)}`,
    type ? `Type Jira : ${type}` : '',
    oneLine(ticket.url, 500),
    '',
    'Je ne choisis rien d’autre que le ticket : le reste est à toi, dans cet ordre.',
    ...steps.map((step, i) => `${i + 1}. ${String(step).replaceAll('{key}', ticket.key)}`),
  ].filter((line, i) => line || i === 3).join('\n');
}
