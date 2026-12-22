# Ticket sources

"From a ticket" lists what the sources of `ticketSources` (profile) return. One file per source:
`github.mjs`, `gitlab.mjs`, `jira.mjs`.

A source is `{ id, list() }`, and `list()` resolves to `{ tickets, why }`:

- `why` is `null`, or `no_credentials`, `no_cli`, `not_signed_in`, `no_repos`, `network`,
  `http_<status>`, `partial` (some were read);
- a ticket is `{ id, source, key, label, repo, title, type, status, statusCategory, isStarted,
  isMine, sprint, isInSprint, updatedAt, url }`. `id` is unique across sources, `key` is what a
  branch carries, `label` what the page shows, `repo` the workspace folder to start in, or `null`
  for the profile's start repo.

To add a source: copy one file, add its name to `TICKET_SOURCES` in `../profile.mjs` and its factory
to the sources built in `../main.mjs`. If its keys are not Jira-shaped, or `ticketPrefixes` must not
filter them out, add its prefix to `FORGE_KEY_PREFIXES`.
