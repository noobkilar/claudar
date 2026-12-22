# A string or class with no literal in the code can still be live

A grep for the `EN_COMPOSED` key, or for the CSS class, finds nothing for these, and all are shown:

- built from two maps: `Accent Clair` (`theme-settings.js`, `SEED_LABEL` + `VARIANT_LABEL`);
- built by an addon's server: `issue créée`, `release modifiée` (effects, `${noun} ${verb}`);
- cut out of a longer literal: `Publier` (effects, `title.split(' : ')[0]` labels the button);
- a class made from data: `fx-k-${kind}`, `fx-mr-${state}`, `scope-${key}`.

Search the addons repository too (their panels use the core's dictionary and CSS), and for the
fragments: `${`, `.split(`. `test/i18n.test.mjs` only guards `EN_SCANNED`.
