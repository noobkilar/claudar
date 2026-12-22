---
name: landing-changes
description: Use before updating a ticket, merging a branch or finishing a merged change. What shipped, direct-merge procedure, checking the running instance.
---

# Landing a change

The rules are `workflow-merge-policy` and `workflow-close-the-loop`. This is the procedure.

## Ticket updates

A ticket crossing four statuses in ten seconds makes its history say the work took no time.
Transitions are picked by target status because workflows differ per issue type.

When the work lands, the ticket says what shipped: the pull request or commit, the repos, and
what is left if anything.

## Direct merge

Only for what `workflow-merge-policy` allows. A pull request with no reviewer is not waiting for
review, it is invisible.

**How a direct merge is made:** still a worktree and a branch, never a commit on `main`. The
repo's own tests and lint stand in for the reviewers. Then `git merge --no-ff <branch>`, never a
fast-forward, with the merge commit carrying what the pull request description would have carried.

## A change to something running

A local dashboard, a service, a tool built from the repo: rebuild or restart it from the main
checkout, then load the page or call the endpoint you changed.
