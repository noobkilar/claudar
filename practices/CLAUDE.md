# Installing a practice from this catalog

The person asks for one or more practices by name (`workflow-git-safety`, `the git-safety skill`,
`the branch guard hook`). Install only what they named; `README.md` lists everything.

- **Ask where, once**: every project (`~/.claude/`) or one repo (`<repo>/.claude/`). Default to
  every project when they do not say.
- **Copy, never link**: the copy is theirs to edit, and it survives this checkout moving.
- **Never overwrite.** A file or folder of the same name already there: show the difference and
  ask. Never merge two versions silently.
- **A rule goes to `rules/`, a skill folder to `skills/`.** A rule that says `Load the \`x\`
  skill` is incomplete without it: install that skill with the rule, and say so.
- **A hook** is copied to `~/.claude/hooks/`, made executable, and registered in
  `~/.claude/settings.json` as `README.md` shows. Read the file first, add the entry to the existing
  `hooks` object without touching any other entry, and keep the file a symlink if it is one (write
  through it).
- Then list what was installed, where, and how to remove it.
