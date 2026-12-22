---
name: code-comments
description: Use before writing or reviewing a comment, docblock, test name or lint suppression. What survives, failure modes with examples, review severity.
---

# Comments

The rule is `workflow-code-comments`. This is the detail behind it.

## What survives

The *why* no name can carry: intent, a non-obvious constraint, a trade-off, a workaround and what
it works around, a business rule. None of it is visible in the code, and leaving it out costs the
next reader real time. One line, then stop. Three lines usually carry one fact, and the second one
is the *what*.

## The short examples

```
// BAD: this used to be typed BaseUser, which threw on the impersonation guard.
// GOOD: account_id comes from a view, untyped: compare loosely.
```

Reasoning and history belong in the commit message and the pull request.

## The failure modes

**The restated what.** The code already says what it does.

```ts
// BAD: restates the call
// Revoke the access token
await revokeAccessToken(tokenId);

// GOOD: a constraint the code cannot show
// account_id comes from a database view and is not cast to int, so compare loosely.
if (account.accountId == accountId) {
```

**The session-written comment.** Not the what, but the reasoning addressed to whoever asked for
the code: "As requested, sorting now happens before filtering", "I went with a Map here, for the
reasons discussed". Cover the conversation and read the line again: if it only makes sense as a
reply to something someone said, it does not belong in the file.

**The history.** "This used to be typed BaseUser, which threw a TypeError" is commit-message
content. It ages badly: the next reader cannot tell whether the old state still matters.

```ts
// BAD
// Changed from forEach to a for loop because of the async bug last sprint.
// GOOD: nothing, or the constraint that still holds
// Sequential on purpose: the API rate-limits parallel writes.
```

**The ticket id.** A ticket moves
or is archived; the code must not depend on it, and access to it can be lost. Ids belong in
the branch, the commit and the pull request.

```ts
// BAD: a unit test is not organised by ticket
it('ABC-1234 rejects an overlapping request', () => {
// GOOD
it('rejects an overlapping request', () => {
```

End-to-end specs organised by ticket, where tooling finds coverage by the key, are the one
exception: there the key is an index, not a stale reference.

## A docblock adds what the signature cannot

Units, ranges, what a null means, what is thrown and when, a side effect. Never a restatement of
the parameter names and types the signature already carries.

## Suppression directives

A suppression directive carries its reason (`eslint-disable-next-line rule -- why`,
`@ts-expect-error why`).

The reason is the one comment the tooling asks for, so it is never noise. It may say the line
predates the rule it suspends and how it leaves:

```ts
// eslint-disable-next-line no-restricted-syntax -- legacy cast, removed with the cast
```

A bare directive with no reason is the finding.

## In review

A comment that violates the rule on an added or changed line is a blocking finding: quote the
line and name the failure mode. Existing comments go when their line is touched, never in a sweep.
