# `hidden` does not hide a `.ui-btn`, and the docks vanish under 900px

- `.ui-btn` sets `display`, which beats the browser's `[hidden]`: `button.hidden = true` leaves it
  visible. Add a `[hidden] { display: none; }` rule where one is hidden (`web/page.html`).
- Under 900px `.dock` is `display: none`, so an addon panel cannot be looked at there. Check its
  narrow layout at about 920px.
