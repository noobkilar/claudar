import { readFileSync } from 'node:fs';

const SIZES = [192, 512];
const iconPath = (size) => `/icons/claudar-${size}.png`;

const MANIFEST = JSON.stringify({
  name: 'Claudar',
  short_name: 'Claudar',
  start_url: '/',
  display: 'standalone',
  background_color: '#05100f',
  theme_color: '#05100f',
  icons: SIZES.map((size) => ({ src: iconPath(size), sizes: `${size}x${size}`, type: 'image/png' })),
});

// Served without the secret: the browser fetches them with no custom header.
export const WEBAPP_FILES = {
  '/manifest.webmanifest': { type: 'application/manifest+json', raw: MANIFEST },
  ...Object.fromEntries(SIZES.map((size) => [iconPath(size), { type: 'image/png', raw: readFileSync(new URL(`../web${iconPath(size)}`, import.meta.url)) }])),
};
