## Tickets, branches and commits

**Before any change to code, config or docs, get a ticket and a branch.** Never commit directly
to `main`. Ask whether a ticket exists; if not, create one (or use the placeholder the project
allows for untracked work, never on a release branch).

Branch names, with `<KEY>` the project's ticket key:

```
stories/<KEY>-<short-description>
bugfixes/<KEY>-<short-description>
ops/<KEY>-<short-description>
```

Commit messages in English, the type read from the branch, the ticket key in the subject:

```
[STORY] #<KEY>

Added approval flow to time-off requests.
```

Never start coding on an existing branch without confirming it is the
right one.

If the repo documents a different convention, the repo wins. Not for answering questions or
read-only research.

Load the `commits-and-branches` skill before naming or creating a branch, or writing a commit
message.
