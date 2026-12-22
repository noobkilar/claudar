## Git safety

**Never track an integration branch** (`main`, a release root, a feature root). Both halves are one
gesture, and the second is the one that gets dropped: `git switch --no-track -c <branch>
origin/<base>`, then `git push -u origin <branch>`. The upstream must be your own branch, or
nothing. If it is an integration branch, run `git branch --unset-upstream` before anything else.

**Never fast-forward an integration branch onto your work.**

**One session writes per working tree.** Before `commit`, `amend`, `rebase`, `merge`, `reset`,
`switch` or `push`, confirm the branch and HEAD are what you last saw. If either moved, another
session is active: stop.

**Before `amend`, `rebase`, `reset` or a force-push, re-read HEAD in the same step.** `--amend`
only targets a commit you just created. Force only with `--force-with-lease`, never on a branch
someone else may hold.

**Stay current with `git merge`, not rebase**, and never interleave a merge with an amend.

Load the `git-safety` skill before creating or pushing a branch or rewriting history, and when
work seems lost.
