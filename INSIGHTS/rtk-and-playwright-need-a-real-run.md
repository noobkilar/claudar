# rtk and Playwright CLI: stubbed installer tests stay green while both are broken

Seen with rtk 1.3.0, @playwright/cli 0.1.26, vitest 5.1.2 on Ubuntu (WSL).

- `npm install -g` can put a binary in a prefix that is not on PATH: install with `--prefix ~/.local`.
- `playwright-cli open` looks for Google Chrome. `~/.playwright/cli.config.json` must name the
  `chromium` channel.
- `install-browser chromium` exits 0 without the system libraries: only opening a page tells.
- `rtk vitest` prints no result at all, pass or fail: vitest is in `exclude_commands`.
- rtk prints its own one-line reports (`PASS (1) FAIL (0)`): anything parsing test output must read them.
- An allow rule for `npx playwright test` does not match the rewritten `rtk playwright test`.
