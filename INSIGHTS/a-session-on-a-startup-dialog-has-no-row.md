# A session held on a startup dialog is not in Claudar's rows

herdr lists the pane as a `claude` agent with status `blocked`, but without a session id the hub
makes no row for it. Anything waiting for "the pane is in the rows" never sees it until the
developer answers: an orchestrator start mark (GH-458) runs to its 120 s expiry on a folder never
trusted. To exercise the listed case on a test herdr without answering the dialog:
`herdr pane report-agent-session --source herdr:claude --agent claude --agent-session-id <uuid> <pane>`.
