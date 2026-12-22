# A test Claudar that starts orchestrators needs its own XDG_RUNTIME_DIR

Claudar writes each orchestrator's MCP config, settings and statuses under
`$XDG_RUNTIME_DIR/claudar/`, named by its id (`mcp-o1.json`). Ids start at `o1` in every state folder, so
a throwaway Claudar that keeps the real `XDG_RUNTIME_DIR` overwrites the files of the developer's own
`o1`. Give both the test server and the test herdr a folder of their own, mode 700.
