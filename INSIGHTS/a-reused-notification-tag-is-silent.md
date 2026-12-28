# A reused notification tag updates in silence

A `new Notification()` with the tag of an earlier one replaces it in place: the system may show no banner and play
no sound, even long after the first was read. The second « Tour terminé » of a session goes unseen that way. Give
each notice its own tag (it still merges the copies several open pages send) and `close()` the previous one.

A stubbed `Notification` does not show it. Watch what the desktop gets, with a visible Chrome on a throwaway
profile: `dbus-monitor --session "interface='org.freedesktop.Notifications'"`, where the second argument of `Notify`
is the id it replaces.
