# Three traps of a scripted run on the isolated page

- A killed fake herdr leaves its socket file: the next one exits on start and the page shows no
  session. Remove the socket before each run.
- The page's routes have no `/api` prefix (`/tests`, `/scripts`, `/layout`): a `page.route` on
  `**/api/...` matches nothing, silently.
- The layout is saved under the throwaway `HOME`, so a rerun starts from the last one and a click on a
  dock tab may fold it. Remove `$HOME/.local/state/claudar` between runs.
