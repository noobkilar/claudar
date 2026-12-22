// Assembles page/page.html into page/out.html with Claudar's page chrome (web/chrome/) inlined at its
// markers. out.html is committed: an installed plugin is copied alone, without the rest of the repo.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const chrome = join(here, '..', '..', 'web', 'chrome');
if (!existsSync(join(chrome, 'chrome.js'))) {
  console.error(`Claudar's web/chrome not found at ${chrome}: build from inside the Claudar repo.`);
  process.exit(1);
}

let page = readFileSync(join(here, 'page/page.html'), 'utf8');
for (const [marker, file] of [['/* __TOKENS_CSS__ */', 'tokens.css'], ['/* __HEADER_CSS__ */', 'header.css'], ['/* __CHROME_CSS__ */', 'chrome.css'], ['/* __CHROME_JS__ */', 'chrome.js']]) {
  if (!page.includes(marker)) {
    console.error(`page.html is missing ${marker}`);
    process.exit(1);
  }
  page = page.replace(marker, () => readFileSync(join(chrome, file), 'utf8'));
}
const out = join(here, 'page/out.html');
if (process.argv.includes('--check')) {
  const current = existsSync(out) ? readFileSync(out, 'utf8') : '';
  if (current !== page) {
    console.error('page/out.html is behind page/page.html or web/chrome: run node build.mjs');
    process.exit(1);
  }
  process.exit(0);
}
writeFileSync(out, page);
console.log(`${out} ${(page.length / 1024).toFixed(1)} KB`);
