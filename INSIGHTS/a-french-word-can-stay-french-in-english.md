# A French word can stay French in the English interface with every test green

Two ways, neither caught by `test/i18n.test.mjs`:

- `scripts/i18n-scan.mjs` skips a lone unaccented word (`Copier`, `Autres`): its English goes in
  `EN_COMPOSED` by hand.
- `web/i18n.js` never translates inside content (`.reply`, `.tool-body`, `pre`, `code`, ...). A control
  Claudar draws there, such as a copy button, must be listed in `INTERFACE`.
