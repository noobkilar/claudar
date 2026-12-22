---
name: git-safety
description: Use before creating or pushing a branch or rewriting pushed history, and when a branch churns, tracks main or work seems lost.
---

# Git safety

The constraints are `workflow-git-safety`. This is why each exists, and how to recover.

## Creating a branch

```bash
git switch --no-track -c <branch> origin/<base>
git push -u origin <branch>       # the first push sets the right upstream
git rev-parse --abbrev-ref --symbolic-full-name @{u} 2>/dev/null || echo "no upstream, good"
```

It must print your own branch, or nothing. If it prints an integration branch, run
`git branch --unset-upstream` before anything else.

## Why each prohibition exists

"Fast-forward" from a merge into `main` means review was bypassed. `git reset --hard` in a tree
someone else holds destroys uncommitted work with no reflog.

- **A branch tracking `main`** turns a bare `git push` into a push onto `main`, and lets a routine
  "stay current" merge end as a fast-forward of `main` onto unreviewed work. `git switch -c x
  origin/main` copies the base's tracking config: the branch is born pointing at `main`. Hence
  `--no-track`, and the first push with `-u` to your own branch.
- **Two sessions in one working tree** move the branch and HEAD under each other. A
  `git commit --amend` then lands on a commit the session never made, and a `git reset --hard`
  discards the other session's uncommitted work, which has no reflog and no stash.
- **A fast-forward on an integration branch** means the merge request or review never happened:
  the branch now simply *is* the unreviewed work.

## Before any write

```bash
git branch --show-current && git rev-parse --short HEAD   # what you last saw?
git status --porcelain                                    # someone else's work in progress?
git rev-parse --abbrev-ref @{u} 2>/dev/null               # your own branch, or nothing
```

Stop if any answer differs from what you expect. Another writer is active.

## Nothing is lost while objects are reachable

```bash
git reflog -20                       # exactly what moved HEAD, and when
git branch --contains <sha>          # where a commit still lives
git cat-file -e <sha> && echo ok     # the object exists, even with no ref on it
git show <sha>:path/to/file          # a file's content at any commit
```

To rescue work off a contested branch, save the patch **outside** the repo
(`git diff > ~/rescue/<ticket>.patch`) so a checkout by another session cannot clobber it, then
stop the other session before re-applying.

## A tracking branch already exists

```bash
git branch --unset-upstream
git push -u origin <your-branch>
```

## How was it merged?

Ask the forge, never infer it from local refs. A squash leaves one new commit and the branch's
own commits never reach the target; a fast-forward leaves no merge commit at all, and no single
commit represents the work. Fetch everything first (`git fetch origin --prune`): a partial fetch
leaves other remote-tracking refs stale, and a stale ref prints a plausible SHA and a plausible log.

## Rewriting pushed history

Only on a branch nobody else holds, with HEAD re-read in the same step, and only with
`--force-with-lease`: it refuses when the remote moved since you last fetched.
