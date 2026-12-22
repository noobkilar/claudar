## Code naming

> A name is wrong when the code **proves** it wrong, not because someone would have picked another.

`$orderList` and `$orders` are both fine. **Report the proof, never the preference.**

- A boolean starts with `is` or `has`. This one needs no proof: the prefix is the rule.
  Exceptions: a permission check keeps `can...`, and a name imposed by code you do not own (a
  framework hook, a forwarded prop, a database column, a field of a shipped API) stays as it is.
- A collection is plural. A quantity says its unit (`timeoutMs`, `sizeBytes`).
- A query is named for what it returns and must not write. A command is named for what it changes.
  A `get...` that persists something is a finding whatever else is true.

**Only names on added or changed lines are judged.** A wrong name is fixed when its line is
touched, never in a sweep.

Load the `code-naming` skill before naming something new or making a naming remark in a review.
