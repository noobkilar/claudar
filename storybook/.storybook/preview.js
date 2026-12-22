import '../../web/chrome/fonts.css';
import tokens from '../../web/chrome/tokens.css?raw';
import header from '../../web/chrome/header.css?raw';
import ui from '../../web/ui.css?raw';
import chrome from '../../web/chrome/chrome.css?raw';
import page from '../../web/page.html?raw';

// The page's own stylesheet, filled the way web/build.mjs fills it, so a component looks as in the app.
const parts = { TOKENS_CSS: tokens, FONTS_CSS: '', HEADER_CSS: header, UI_CSS: ui, CHROME_CSS: chrome };
const sheet = page.slice(page.indexOf('<style>') + '<style>'.length, page.indexOf('</style>'))
  .replace(/\/\* __(\w+)__ \*\//g, (_, name) => parts[name] ?? '');

// The app is one full-height screen; a story is a page that scrolls.
const style = document.createElement('style');
style.textContent = `${sheet}\nhtml, body { height: auto; } body.sb-show-main { display: block; overflow: auto; }`;
document.head.append(style);

export default {
  globalTypes: {
    theme: { description: 'Theme', toolbar: { title: 'Theme', icon: 'mirror', items: ['light', 'dark'], dynamicTitle: true } },
  },
  initialGlobals: { theme: 'dark' },
  decorators: [(story, { globals }) => {
    document.documentElement.setAttribute('data-theme', globals.theme);
    return story();
  }],
};
