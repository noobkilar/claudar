# A new French string goes in `EN_SCANNED`, not `EN_COMPOSED`

`web/i18n-en.js` has two objects. `test/i18n.test.mjs` compares `scripts/i18n-scan.mjs`'s findings
with `EN_SCANNED` only, both ways: a literal the scan sees must be there, and an entry the scan no
longer sees fails as stale. `EN_COMPOSED` holds what the scan cannot see (a text the server sends, a
sentence without the accents or words the scan looks for). A string added at the end of the file
lands in `EN_COMPOSED` and the test still says it has no English.
