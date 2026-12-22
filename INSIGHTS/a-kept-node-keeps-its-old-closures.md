# A node kept because it draws the same still holds its old listeners

`isEqualNode` compares markup only. A redraw that keeps the old node (`patchChildren`,
`swapIfChanged`) keeps its closures, the values of its fields, and whatever async callback it was
waiting for.

- Put in an attribute whatever a listener was built from and the markup does not show
  (`data-sig`, `data-at`, `data-ids`).
- Do not apply it to the node an addon returns from `render`: an addon that fills it later
  (`addons/hello`) would be left with its placeholder.
