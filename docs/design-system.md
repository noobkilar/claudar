# Design system

Colours and shapes live in `web/chrome/tokens.css`, shared chrome in `web/chrome/chrome.css`.

## Components

Controls are built by `web/ui.js` and styled by `web/ui.css`, never by hand: addons get the same
functions as `claudar.ui`. Radii and font sizes come from the `--r-*` and `--fs-*` tokens. Every
component shows in Settings, "Thème", under "Composants".

`test/ui.test.mjs` enforces this for the families already moved.

## Narrow windows

Under 900px `web/phone.js` puts `is-phone` on the body: one view at a time (sessions, conversation,
addons) with a bottom bar, no dock, no floating window, and the header's controls behind « ⋯ ».
Phone rules are written under `body.is-phone`, never in a second media query. What the phone view
picks is kept in the page: the dock layout is shared with the wide screens.

## One scroll

A view never shows a scrollbar inside something that already scrolls.

- One element scrolls per column: the conversation, a dock body, a dialog's content pane. Two
  columns side by side may each have their own.
- A dialog with a fixed header or side list bounds its grid row (`minmax(0, 1fr)`) and hides its
  own overflow, so only its pane scrolls.
- A long box inside a scrolling view (output, diff, JSON) is cut with `overflow-y: hidden` and
  listed in `CLIPPED` (`web/clip.js`), which adds "Tout afficher". A list is not capped at all.
- Only a floating overlay (menu, popover) may cap its height and scroll.

`test/single-scroll.test.mjs` enforces the last two points.
