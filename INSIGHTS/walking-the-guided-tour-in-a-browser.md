# Walking the welcome and the tour with Claudar's Playwright CLI

- Under `scripts/playwright-cli`, `navigator.webdriver` reads `false`: a fresh page opens the welcome
  without `?welcome`, and its dialog swallows the clicks of the script.
- `?welcome=1` stays in the URL across the language reload, which reopens the welcome instead of
  resuming the tour: `history.replaceState` it away first.
- Hiding `.tour` to hit-test what the spot lights restarts the card's `tour-in` animation: wait
  before the screenshot, or every card looks half transparent.
- The throwaway server keeps the selected session: at 390 px the list is then not the view shown.
- The scratchpad can be shared with another session: take a folder of your own, or the fake herdr
  dies with `EADDRINUSE` while its old socket still answers.
