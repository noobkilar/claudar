# A headless probe undercounts what an interactive session loads

Seen on Claude Code 2.1.348. `claude -p` answered before the claude.ai connectors had connected: a
probe in this repo started at 37k tokens, 43k with `MCP_CONNECTION_NONBLOCKING=false`, and real
interactive sessions at about 53k. Set that variable, compare probes with each other only, and take
absolute figures from a real transcript (the first assistant record's `usage`).
