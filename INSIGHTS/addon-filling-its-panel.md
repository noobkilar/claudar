# An addon that must fill its dock panel needs two things in `web/page.html`

A dock gives a definite height only to the addons named in the `.dock-body:has(> .addon > ...)`
rules; any other grows with its content and is clipped, so a `height: 100%` grid inside it
never constrains. Its `iframe` also inherits `.addon iframe { min-height: 420px }`, which beats a
single-class rule: scope the override as `.addon .<class>`. Measure the boxes in a browser, a
screenshot alone reads as a list that is too tall.
