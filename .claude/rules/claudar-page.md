---
paths:
  - "web/**"
---

# The page

- Controls come from `web/ui.js`, never built by hand. Colours, radii and font sizes come from the
  tokens (`web/chrome/tokens.css`). See `docs/design-system.md`.
- No scrollbar inside something that already scrolls: a long box is cut and listed in `web/clip.js`.
- No bundler: a new module in `web/` is added to `MODULES` in `web/build.mjs`, in dependency order,
  and no two modules declare the same top-level name.
- A new French string gets its English in `EN_SCANNED` (`web/i18n-en.js`); `EN_COMPOSED` is only
  for what `scripts/i18n-scan.mjs` cannot see.
- A visual change is looked at in a browser, at a wide and a narrow window.
