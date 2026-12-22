---
name: planning
description: Use before writing or changing a spec or plan. Task layout, units, tickets, endpoint data contract, feature-flag verdict, master and sub-plans across repos.
---

# Specs and plans

The rules are `workflow-plan-before-code`, `workflow-data-contract`, `workflow-feature-flag` and
`workflow-cross-repo-plans`. This is how to write what they ask for.

## Tasks

**Every task in a plan names its files, and right under them the rules that govern those files.**
A rule scoped by path loads when Claude *reads* a matching file, never when it *creates* one, so
the task that writes a new file is exactly the one whose rules would otherwise never load.

**Scope a prohibition to where it can be broken**, not to where it is already respected.

**A task that carries logic names the units it is split into**, before the first line of code:
which modules, services or components, and what each one takes. A monolith is never written in
one sitting; it accumulates when nothing said where the lines go.

**A plan or spec declares its tickets**, so its status can be traced to the work.

## Endpoint data contract

The contract shows:

- the full response for one item: every field, its type, its nullability and an example value,
  plus the envelope (`{ data, meta }` or whatever the API uses);
- the request body of a mutation, with the same detail;
- the split of responsibilities: what the API provides (stored values, derived flags) and what
  the client derives itself (a label translated from a key, a formatted date).

The contract is what both sides build against. Writing it in the plan lets back end and front end
work in parallel, surfaces naming and shape debates before code exists, and gives the reviewer a
reference for the serializer.

## Feature flag

Decide it before implementation, because it shapes the code: where the gate lives, what the
tests cover, what the release needs provisioned before the merge.

A yes owes four things:

- the exact key, on the project's naming convention;
- where it is registered in code;
- a blocking, human-only task to provision it in every environment;
- the removal condition. A flag with no stated exit becomes permanent debt.

A flag can be narrowed to one customer by a segment, so "it must only affect customer X" is not by
itself a reason to reject one.

## Cross-repo plans

- The master owns sequencing, delivery order and the shared contracts (API payloads, events,
  schemas). It lives in the repo that coordinates the others, or the one the team agrees on.
- Each sub-plan owns its repo's implementation detail and opens with a reference to the master.
- Neither restates the other: a contract written twice drifts.

**The file name carries the ticket id**: the master's is the parent ticket, each sub-plan's its
own. A plan whose name carries no id cannot be found by the tooling that looks it up by ticket.
