# herdr drops a space with its last tab

Closing the only tab of a workspace removes the workspace: a session closed, then resumed, comes back
in whatever space has the focus. Open the new tab first, in the old one's `workspace_id`, close the old
tab, then type the `claude --resume` line (`beforeStart` in `launcher.resume`). Two `claude` processes
never hold the same session id that way.
