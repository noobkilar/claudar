# Practices: pick what you want

Generic working flows for Claude Code: rules, skills and hooks a team settled on after a year of
daily use. **Nothing here is installed by Claudar.** Read, pick, and copy what fits; leave the rest.
Why each one exists: [`../docs/ai-practices.md`](../docs/ai-practices.md).

The quickest way: open Claude Code in this folder and ask, for example
*"install workflow-git-safety and the git-safety skill"*. `CLAUDE.md` here tells it how.

## Rules

A rule is a short constraint Claude reads in every session. Copy it into `~/.claude/rules/`
(every project) or a repo's `.claude/rules/` (that repo only).

| Rule | What it makes Claude do |
|---|---|
| [`workflow-writing-tone`](rules/workflow-writing-tone.md) | write for a senior peer: precise terms, brief but complete, no assistant tics, no long dashes |
| [`workflow-code-comments`](rules/workflow-code-comments.md) | comment only the why, never the history; no ticket ids in code; reasons on lint suppressions |
| [`workflow-code-naming`](rules/workflow-code-naming.md) | judge a name only when the code proves it wrong; `is`/`has` booleans, plural collections, units |
| [`workflow-git-safety`](rules/workflow-git-safety.md) | never track `main`, one writer per working tree, re-read HEAD before amend, rebase or force |
| [`workflow-ai-attribution`](rules/workflow-ai-attribution.md) | a `Co-Authored-By` trailer on every commit it writes, never through a hook |
| [`workflow-working-in-a-repo`](rules/workflow-working-in-a-repo.md) | read before editing, stay in the current repo, one commit per repo |
| [`workflow-learning-loop`](rules/workflow-learning-loop.md) | an `INSIGHTS/` folder read at task start and written when a detour ends |
| [`workflow-response-language`](rules/workflow-response-language.md) | answer in your language, write files in English |
| [`workflow-plan-before-code`](rules/workflow-plan-before-code.md) | find or write a plan first; each task names its files, rules and units |
| [`workflow-data-contract`](rules/workflow-data-contract.md) | a new endpoint's JSON shape in the plan, before the code |
| [`workflow-definition-of-done`](rules/workflow-definition-of-done.md) | done means the user's flow works for real, before review and the pull request |
| [`workflow-feature-flag`](rules/workflow-feature-flag.md) | every spec says in writing whether it ships behind a flag, and how the flag leaves |
| [`workflow-cross-repo-plans`](rules/workflow-cross-repo-plans.md) | one master plan plus one sub-plan per repo, each contract owned once |
| [`workflow-branches-and-commits`](rules/workflow-branches-and-commits.md) | a ticket and a branch before code; branch and commit naming |
| [`workflow-merge-policy`](rules/workflow-merge-policy.md) | product code through review; tooling may merge directly, through a branch and `--no-ff` |
| [`workflow-links-and-context`](rules/workflow-links-and-context.md) | every pull request or ticket named with its link and its live state |
| [`workflow-close-the-loop`](rules/workflow-close-the-loop.md) | the ticket follows the work; a merged change is done when the running instance serves it |
| [`workflow-drafts`](rules/workflow-drafts.md) | a message for someone else stays a draft, states read live, one item per line |
| [`workflow-worktrees`](rules/workflow-worktrees.md) | every worktree under `<projects>/.worktrees/`, every Docker stack in a numbered slot |

## Skills

A skill holds the detail a rule points to, loaded only when it applies. Copy the folder into
`~/.claude/skills/`. A rule keeps what must never happen and says when to load its skill: take both,
the rule alone misses the formats and the procedure.

| Skill | Goes with |
|---|---|
| [`code-comments`](skills/code-comments/SKILL.md) | `workflow-code-comments`: the failure modes, before and after |
| [`code-naming`](skills/code-naming/SKILL.md) | `workflow-code-naming`: the table of what proves a name wrong |
| [`git-safety`](skills/git-safety/SKILL.md) | `workflow-git-safety`: creating a branch, why each rule exists, recovering lost work |
| [`insights`](skills/insights/SKILL.md) | `workflow-learning-loop`: the entry format and the reconciliation steps |
| [`planning`](skills/planning/SKILL.md) | `workflow-plan-before-code`, `workflow-data-contract`, `workflow-feature-flag`, `workflow-cross-repo-plans`: what a spec or plan contains |
| [`commits-and-branches`](skills/commits-and-branches/SKILL.md) | `workflow-branches-and-commits`, `workflow-ai-attribution`: names, commit format, trailer commands |
| [`landing-changes`](skills/landing-changes/SKILL.md) | `workflow-merge-policy`, `workflow-close-the-loop`: direct merge, ticket update, running instance |
| [`drafting-messages`](skills/drafting-messages/SKILL.md) | `workflow-drafts`: item lines, the ask, the checklist |

## Hooks

A hook runs on every matching event, so it holds even when Claude forgets a rule. Both need Node.
Copy the script to `~/.claude/hooks/`, make it executable, and add it to `~/.claude/settings.json`
next to the hooks you already have.

| Hook | Event | Does |
|---|---|---|
| [`guard-branch-tracking.mjs`](hooks/guard-branch-tracking.mjs) | `PreToolUse`, matcher `Bash` | refuses a branch created from `main` (or a release root) without `--no-track`. `CLAUDAR_INTEGRATION_BRANCHES` changes which branches count |
| [`response-language.mjs`](hooks/response-language.mjs) | `UserPromptSubmit` | reminds Claude each turn which language you write in; `~/.config/claudar/response-language` pins it |

```json
{
  "hooks": {
    "PreToolUse": [{ "matcher": "Bash", "hooks": [{ "type": "command", "command": "\"$HOME/.claude/hooks/guard-branch-tracking.mjs\"" }] }],
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "\"$HOME/.claude/hooks/response-language.mjs\"" }] }]
  }
}
```

## Make them yours

These are starting points. Rename the ticket key, change the branch names, drop a step from the
definition of done: a rule nobody follows costs its length in every session for nothing.
