// fonts.css with every font file inlined as a data URL, for a board built into one HTML file.
//
//   import { inlineFontsCss } from './fonts.mjs';
//   page = page.replace('/* __FONTS_CSS__ */', () => inlineFontsCss());
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export function inlineFontsCss() {
  return readFileSync(join(here, 'fonts.css'), 'utf8').replace(/url\('(fonts\/[^']+\.ttf)'\)/g, (_, file) => {
    const base64 = readFileSync(join(here, file)).toString('base64');
    return `url(data:font/ttf;base64,${base64})`;
  });
}
