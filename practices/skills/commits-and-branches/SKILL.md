---
name: commits-and-branches
description: Use before naming or creating a branch, writing a commit message or opening a pull request. Branch names, commit format, AI attribution commands.
---

# Branches and commits

The rules are `workflow-branches-and-commits` and `workflow-ai-attribution`. A repo that documents
a different convention wins.

## Branch names

Branch names, with `<KEY>` the project's ticket key:

```
stories/<KEY>-<short-description>
bugfixes/<KEY>-<short-description>
ops/<KEY>-<short-description>
```

Work spanning several tickets gets a root branch and sub-branches:

```
features/<name>/<KEY>-root
  ├── features/<name>/stories/<KEY>-<description>
  └── features/<name>/bugfixes/<KEY>-<description>
```

## Commit message

Commit messages in English, the type read from the branch, the ticket key in the subject:

```
[STORY] #<KEY>

Added approval flow to time-off requests.
```

## Attribution trailer

A commit made from the shell gets nothing automatically: put the trailer in the message body, or
amend it on, then verify it landed.

```bash
git commit --amend --no-edit --trailer "Co-Authored-By: Claude <model name> <noreply@anthropic.com>"
git log -1 --format='%(trailers:key=Co-Authored-By)'
```

Why never a git hook: a hook stamps every commit, human ones included, and inflates the statistics
the trailer exists to measure.

The pull request description ends with the trailer too: a squashed merge keeps the description,
not the commits.
