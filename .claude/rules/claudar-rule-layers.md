---
paths:
  - "rules/**"
  - "skills/**"
  - "practices/**"
  - "server/claudar-layer.mjs"
---

# The two rule layers

- `rules/claudar-*` and `skills/claudar-*` reach only the sessions Claudar starts. What holds in any
  session goes in `practices/`.
- A rule keeps the prohibitions, the exceptions that bound them and the trigger that loads its
  skill; how-to and reasons go in the skill.
- The Claudar rules stay under 9,000 characters together: Claude Code keeps 10,000 of a hook's
  context.
- A moved or reworded instruction updates `test/fixtures/rule-coverage.json`: no instruction of
  `test/fixtures/rule-inventory.json` is left without its quote.
