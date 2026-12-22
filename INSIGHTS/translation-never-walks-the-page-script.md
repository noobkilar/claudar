# The translation layer must never read the page's own script

`translateTree(document.body)` walks every text node, and the built page keeps its whole bundle
(about 1.8 MB) in a `<script>` at the end of the body. A dictionary pattern that starts with `{}`
(such as `{} fichier{} non commité{}`, from the effects addon) is tried against that text and its
lazy groups backtrack until the tab freezes: the page never reaches `domcontentloaded`, with no
error in the console.

It surfaced only when an addon shipped its own dictionary (`manifest.i18n`), because the core
dictionary has no pattern that costly. `web/i18n.js` now skips `SCRIPT`, `STYLE`, `TEMPLATE` and
`NOSCRIPT` nodes and leaves any text over 2000 characters alone.

To check a dictionary change, load the page in an isolated rig with an addon installed and the
language set to English: a frozen page, not a failing test, is the symptom.
