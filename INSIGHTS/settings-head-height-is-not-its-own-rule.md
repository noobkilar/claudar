# The settings header is 48px, not what `.settings-head` says

The computed padding of `.settings-head` is `8px 0`: the window-head rule wins over the
`16px 0 10px` written on `.settings-head`. Anything that depends on the header's height (a sticky
`top`) is measured in a browser, never added up from the CSS.
