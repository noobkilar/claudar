# Check a gesture by what the user sees after it, from a fresh page

The Effects rule buttons passed a Playwright check ("the dialog closed") while unusable: on a card
the choices floated past the panel and were cut off, nothing confirmed the rule, and « Approuvées »
is hidden by default, so an approved card simply vanished. Screenshot each surface with its choices
open and after the choice, with `localStorage` cleared so the shipped defaults apply.
