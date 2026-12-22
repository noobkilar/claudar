# Emptying Claude Code's prompt box takes a double Escape

Seen on Claude Code 2.1.346, herdr 0.9.5. `Escape Escape` sent in one call empties the box, several
lines included. `ctrl+u` removes one line only, and two Escapes 2 s apart do nothing. With the
`/` menu open the first pair only closes the menu. On an empty box a double Escape opens the rewind
menu: read the box before each try.
