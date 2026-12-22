# The subagent-driven workspace is the same for every plan.md

superpowers' `sdd-workspace` names the directory after the plan file, so every plan of this repo
(`docs/superpowers/plans/<date>-<slug>/plan.md`) gets `.superpowers/sdd/plan/`. Looking for a
ledger by the slug finds nothing, and creating one then overwrites the one left by an earlier
session. List `.superpowers/sdd/plan/` before writing `progress.md`, and read its first line.
