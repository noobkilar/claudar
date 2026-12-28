// Builds web/out/index.html: the chrome and tokens in web/chrome/, then the page modules
// concatenated in dependency order into one script (no bundler, no dependency).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MODULES = ['uistate.js', 'carry.js', 'i18n-en.js', 'i18n.js', 'forge.js', 'graph.js', 'format.js', 'theme.js', 'untilanswered.js', 'api.js', 'sessionload.js', 'listwindow.js', 'ui.js', 'notices.js', 'phone.js', 'tooltips.js', 'images.js', 'translate.js', 'tools.js', 'clip.js', 'explain.js', 'cleared.js', 'conversation.js', 'keeptyped.js', 'held.js', 'orchestrator.js', 'tickets.js', 'spacedialog.js', 'bringin.js', 'relaunch.js', 'menu.js', 'blocked.js', 'controls.js', 'testparse.js', 'runsplit.js', 'testsview.js', 'scriptsview.js', 'agentsview.js', 'tasksview.js', 'secretsview.js', 'jsontree.js', 'boardsmenu.js', 'sessionline.js', 'updates.js', 'selfupdate.js', 'terminal.js', 'shortcuts.js', 'dictation.js', 'draftsync.js', 'composer.js', 'addoncard.js', 'addonsettings.js', 'dock.js', 'installed.js', 'addonlinks.js', 'orchestrationview.js', 'addons.js', 'backlogview.js', 'start.js', 'uigallery.js', 'marketplace.js', 'theme-settings.js', 'message-theme-settings.js', 'display.js', 'autocompact.js', 'statusbar.js', 'dictation-settings.js', 'profile-settings.js', 'journal-settings.js', 'plugins-panel.js', 'notices-settings.js', 'runnerstats.js', 'runnerusage.js', 'tabcounts.js', 'tour.js', 'welcome.js', 'settings.js', 'perf.js', 'app.js'];

const chromeDir = join(here, 'chrome');
const chromeFile = (name) => readFileSync(join(chromeDir, name), 'utf8');
const { inlineFontsCss } = await import(pathToFileURL(join(chromeDir, 'fonts.mjs')).href);

function stripModule(name) {
  return readFileSync(join(here, name), 'utf8')
    .replace(/^import [^;]+;\n/gm, '')
    .replace(/^export \{[^}]*\};\n/gm, '')
    .replace(/^export (?=(async )?function|const|let|class)/gm, '');
}

const declared = new Map();
const bodies = MODULES.map((name) => {
  const body = stripModule(name);
  for (const m of body.matchAll(/^(?:async )?(?:function|const|let|class) ([A-Za-z_$][\w$]*)/gm)) {
    if (declared.has(m[1])) throw new Error(`${m[1]} is declared in both ${declared.get(m[1])} and ${name}`);
    declared.set(m[1], name);
  }
  return `// ---- ${name}\n${body}`;
});

// The modules share one scope once imports are stripped: an import of a name no module declares
// would only fail when the page calls it, so the build refuses it.
for (const name of MODULES) {
  const source = readFileSync(join(here, name), 'utf8');
  for (const m of source.matchAll(/^import \{([^}]*)\} from '\.\/([\w-]+\.js)';/gm)) {
    for (const imported of m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
      if (!declared.has(imported)) throw new Error(`${name} imports ${imported} from ${m[2]}, which no module declares`);
    }
  }
}

const app = `(() => {\n'use strict';\n${bodies.join('\n')}\n})();`.replace(/<\/script/gi, '<\\/script');
let page = readFileSync(join(here, 'page.html'), 'utf8');
const put = (marker, value) => {
  if (!page.includes(marker)) throw new Error(`marker ${marker} missing`);
  page = page.replace(marker, () => value);
};
put('/* __TOKENS_CSS__ */', chromeFile('tokens.css'));
put('/* __FONTS_CSS__ */', inlineFontsCss());
put('/* __HEADER_CSS__ */', chromeFile('header.css'));
put('/* __UI_CSS__ */', readFileSync(join(here, 'ui.css'), 'utf8'));
put('/* __CHROME_CSS__ */', chromeFile('chrome.css'));
put('/* __CHROME_JS__ */', chromeFile('chrome.js'));
put('/* __APP_JS__ */', app);
// The app's icon: the launcher's file, as the tab's favicon and the logo beside the name.
const iconSvg = readFileSync(join(here, '..', 'icon.svg'), 'utf8').trim();
put('__ICON_HREF__', `data:image/svg+xml,${encodeURIComponent(iconSvg)}`);
put('<!-- __LOGO_SVG__ -->', iconSvg);
mkdirSync(join(here, 'out'), { recursive: true });
writeFileSync(join(here, 'out/index.html'), page);
console.log(`web/out/index.html: ${Math.round(page.length / 1024)} KB, ${MODULES.length} modules`);
