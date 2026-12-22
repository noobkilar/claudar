## Endpoint data contract

**A new endpoint, or a change to an endpoint's payload, gets its data contract in the plan**,
before implementation: the explicit JSON exchanged with the client. A plan introducing an endpoint
without its contract is incomplete.

The contract shows:

- the full response for one item: every field, its type, its nullability and an example value,
  plus the envelope (`{ data, meta }` or whatever the API uses);
- the request body of a mutation, with the same detail;
- the split of responsibilities: what the API provides (stored values, derived flags) and what
  the client derives itself (a label translated from a key, a formatted date).

Load the `planning` skill before writing or changing a spec or plan.
