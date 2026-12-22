# A change under `web/chrome/` also rebuilds the journal page

`plugins/claudar-journal/page/build.mjs` inlines `web/chrome/` into the committed `page/out.html`.
Editing `chrome.js` or `tokens.css` alone fails `plugins/claudar-journal/test/page.test.mjs`
(« page/out.html is behind »). Put page-only behaviour in `web/`, or rebuild and commit `out.html`.
