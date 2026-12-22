// What « Depuis un ticket » shows, without the page.
const SOURCE_NAMES = { github: 'GitHub', gitlab: 'GitLab', jira: 'Jira' };
const SOURCE_CLIS = { github: 'gh', gitlab: 'glab' };

export const sourceNamesOf = (sources) => sources.map((s) => SOURCE_NAMES[s] ?? s).join(', ');

export function filterTickets(tickets, { query = '', status = '', isSprintOnly = false, isMineOnly = false } = {}) {
  const q = query.trim().toLowerCase();
  return tickets.filter((t) => (!q || `${t.key} ${t.label} ${t.title} ${t.status} ${t.type}`.toLowerCase().includes(q))
    && (!status || `${t.source}|${t.status}` === status) && (!isSprintOnly || t.isInSprint) && (!isMineOnly || t.isMine));
}

// Two repositories can both have a `GH-1`: a forge ticket only takes the sessions of its own
// repository and of that repository's worktrees.
export function ticketGroupOf(groups, ticket) {
  const group = groups.find((g) => g.kind === 'ticket' && g.label === ticket.key);
  if (!group || !ticket.repo) return group ?? null;
  const own = new RegExp(`^${ticket.repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(-[A-Z][A-Z0-9]*-\\d+.*)?$`);
  const sessions = group.sessions.filter((s) => own.test(s.repo ?? ''));
  return sessions.length ? { ...group, sessions, count: sessions.length } : null;
}

export function sourceNoteOf({ source, why }) {
  if (!why) return null;
  const name = SOURCE_NAMES[source] ?? source;
  const cli = SOURCE_CLIS[source];
  if (why === 'no_credentials') return `${name} : aucun jeton Atlassian, le fichier de jeton du profil est absent.`;
  if (why === 'no_cli') return `${name} : la commande ${cli} n’est pas installée.`;
  if (why === 'not_signed_in') return `${name} : pas de connexion, lance « ${cli} auth login ».`;
  if (why === 'no_repos') return `${name} : aucun dépôt du dossier des projets n’est sur cette forge.`;
  if (why === 'network') return `${name} ne répond pas.`;
  if (why === 'partial') return `${name} : une partie des tickets n’a pas pu être lue.`;
  return `${name} a refusé la lecture (${why}).`;
}
