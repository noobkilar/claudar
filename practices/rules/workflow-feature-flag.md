## Feature-flag decision

Any spec or plan that introduces **user-facing behaviour** answers in writing:

> **Does this ship behind a feature flag?**

**Even when the answer is no.** "No flag: internal change, no visible surface" is a valid answer.
Silence is not: a reviewer must never have to guess whether the rollout was considered.

Decide it before implementation.

A yes owes four things:

- the exact key, on the project's naming convention;
- where it is registered in code;
- a blocking, human-only task to provision it in every environment;
- the removal condition. A flag with no stated exit becomes permanent debt.

**A flag never expresses authorization, and a permission never stages a rollout.** A flag can be
narrowed to one customer by a segment, so "it must only affect customer X" is not by itself a
reason to reject one.

Load the `planning` skill before writing or changing a spec or plan.
