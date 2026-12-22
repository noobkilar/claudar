# The welcome and the tour never show in a driven browser

`maybeWelcome` and `maybeStartTour` return early on `navigator.webdriver`, and `?welcome=1` skips
the `isNew` check it is meant to verify. Override it before the page loads:

```js
await page.addInitScript(() => Object.defineProperty(Object.getPrototypeOf(navigator), 'webdriver', { get: () => false }));
```

A first run also needs no session: a separate `herdr --session <name> server` under a throwaway
`HOME` gives that, where the fake herdr always returns an agent.

Stop that Claudar by the pid listening on its port: the `$!` of `setsid ... &` is not it.
