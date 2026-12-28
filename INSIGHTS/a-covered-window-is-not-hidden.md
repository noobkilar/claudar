# A covered window is not hidden: read the focus too

`document.hidden` stays false for a Claudar window behind another one or on a second screen, on Wayland for
certain. A desktop notification sent only when the page is hidden never comes in the case it is for. « Looked at »
is `!document.hidden && document.hasFocus()`.

With several pages open, none of them knows whether another is looked at: the one that is says so on a
`BroadcastChannel`, and the others wait a moment before calling the system.
