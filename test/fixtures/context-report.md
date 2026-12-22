## Context Usage

**Model:** claude-opus-5-5  
**Tokens:** 119.4k / 400k (30%)

### Estimated usage by category

| Category | Tokens | Percentage |
|----------|--------|------------|
| System prompt | 4.6k | 1.1% |
| System tools | 24.3k | 6.1% |
| MCP tools | 3k | 0.7% |
| MCP server instructions | 5.2k | 1.3% |
| MCP tools (deferred) | 506.6k | 126.7% |
| System tools (deferred) | 27.8k | 7.0% |
| Custom agents | 2.9k | 0.7% |
| Memory files | 49.7k | 12.4% |
| Skills | 9.9k | 2.5% |
| Messages | 19.8k | 5.0% |
| Free space | 247.6k | 61.9% |
| Autocompact buffer | 33k | 8.3% |

### MCP Tools

| Tool | Server | Tokens |
|------|--------|--------|
| mcp__claude_ai_Claude_Docs__batch | claude_ai_Claude_Docs | 158 |
| mcp__claude_ai_Claude_Docs__guide | claude_ai_Claude_Docs | 227 |
| mcp__claude_ai_Claude_Docs__update | claude_ai_Claude_Docs | 338 |
| mcp__plugin_context7_context7__query-docs | plugin_context7_context7 | 1.1k |
| mcp__plugin_context7_context7__resolve-library-id | plugin_context7_context7 | 1.1k |

### Other MCP tools, by server

| Server | Tools | Tokens if all were loaded |
|--------|-------|---------------------------|
| claude_ai_Compliance | 252 | 215.4k |
| plugin_design_figma | 51 | 51.8k |
| claude_ai_Slack | 30 | 35.4k |
| claude_ai_Atlassian_MCP | 28 | 34.9k |
| claude_ai_Gmail | 31 | 30.7k |
| flagsmith | 57 | 27.8k |
| claude_ai_Crm | 29 | 11.4k |
| claude-in-chrome | 20 | 11.3k |
| claude_ai_Google_Drive | 15 | 11.2k |
| claude_ai_Google_Calendar | 9 | 11.1k |
| and 79 more |  | 65.6k |

### Custom Agents

| Agent Type | Source | Tokens |
|------------|--------|--------|
| alan-agent | User | 343 |
| group-testing-parse-bug | User | 282 |
| group-testing-post-to-slack | User | 248 |
| spa-data-cy-engineer | User | 225 |
| fixture-generator | User | 212 |
| group-testing-patch-qa-agents | User | 168 |
| bug-investigator | User | 167 |
| group-testing-run | User | 166 |
| e2e-debugger | User | 165 |
| group-testing-create-jira-ticket | User | 151 |
| and 6 more |  | 733 |

### Memory Files

| Type | Path | Tokens |
|------|------|--------|
| AutoMem | /home/user/.claude/projects/-home-user-work-acme-acme-orchestrator/memory/MEMORY.md | 11.3k |
| Project | /home/user/work/acme/acme-orchestrator/CLAUDE.md | 7.1k |
| Project | /home/user/work/acme/acme-orchestrator/.claude/rules/meta-standards.md | 2.8k |
| Project | /home/user/work/acme/acme-orchestrator/.claude/rules/doc-archival.md | 2.2k |
| Project | /home/user/work/acme/acme-orchestrator/.claude/rules/browser-validation.md | 1.9k |
| Local | /home/user/work/acme/acme-orchestrator/CLAUDE.local.md | 1.9k |
| Project | /home/user/work/acme/acme-orchestrator/.claude/rules/repos.md | 1.6k |
| User | /home/user/.claude/rules/planning-rule.md | 1.3k |
| User | /home/user/.claude/rules/writing-tone.md | 1.2k |
| User | /home/user/.claude/rules/personal-tooling-direct-merge.md | 1.2k |
| and 33 more |  | 17.4k |

### Skills

| Skill | Source | Tokens |
|-------|--------|--------|
| dataviz | Built-in | ~480 |
| code-review | Built-in | ~410 |
| claude-api | Built-in | ~400 |
| compliance-infra | User | ~380 |
| anthropic-skills:docs | claude.ai sync | ~340 |
| day-journal:day-journal | Plugin (day-journal) | ~280 |
| envboard-remote | User | ~280 |
| db-console | User | ~270 |
| chrome-browser | claude.ai sync | ~260 |
| dev-replies | User | ~250 |
| and 171 more |  | ~6.6k |


