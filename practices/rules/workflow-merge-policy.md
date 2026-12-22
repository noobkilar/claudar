## Merge policy by kind of change

**Product code always goes through a reviewed pull request**, with two reviewers who are
developers.

**A change that ships nothing to a user may merge directly**, when the team has granted that
licence to the person doing it. The test: nothing the change touches reaches a user, at build
time or at run time.

- In scope: CI and test tooling, scripts, the Claude layer (`.claude/`, `CLAUDE.md`), git hooks,
  configuration read only by tooling.
- Out of scope: anything the product loads, dependencies and lockfiles, build or test
  configuration the product build reads.
- **A change mixing both kinds is split**, or stays a pull request. When the boundary is unclear
  for a file, it is a pull request.

A direct merge still takes a worktree and a branch, never a commit on `main`, never a fast-forward.

**Two limits.** A pull request where a reviewer has an open thread is not taken over: answer it
first. And only `main`: a release branch receives a fix by a reviewed cherry-pick.

Load the `landing-changes` skill before merging.
