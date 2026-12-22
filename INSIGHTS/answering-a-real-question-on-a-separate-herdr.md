# Driving a real Claude Code question on a separate herdr

- The trust dialog of a new folder preselects "No, exit": `herdr pane send-keys <pane> Down`, then `Enter`.
- `send-keys` refuses `BSpace` (`unsupported key`).
- The page opens on the welcome dialog, then the tour: both intercept clicks until « Plus tard » and
  « Passer la visite ».
- A single single-select question is sent by the click on its option: there is no send button to wait for.
- Text half typed in the terminal's free-text row goes to the session as `note:` when an option is
  then picked (2.1.348).
