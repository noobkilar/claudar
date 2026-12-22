# HERDR_SOCKET_PATH does not isolate a herdr server

`HERDR_SOCKET_PATH=<other> herdr server` listens elsewhere but restores the main
`~/.config/herdr/session.json` and saves over it: every real session is resumed a second time, in a
server nobody sees. Only `herdr --session <name>` or another `HOME` gives a server its own layout.

The copies show up as `claude --resume <id>` processes whose `HERDR_PANE_ID` is not in
`herdr pane list`. They write the same status file as the originals. To stop such a server, back up
`session.json` first and use SIGKILL: a clean stop may save its layout over the real one.
