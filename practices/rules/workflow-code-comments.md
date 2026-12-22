## Code comments

**As few as possible.** The best comment is a name that made it unnecessary: rename the variable,
the function or the class, or extract a method.

What survives is the *why* no name can carry: a constraint, a trade-off, a workaround and what it
works around, a business rule. One line, then stop. A comment that paraphrases the line below it
is deleted.

**A comment states the constraint that holds today**, readable by someone who never saw the
session, the ticket or the review. Never the reasoning that produced the code, never its history:
those belong in the commit message and the pull request.

- **No ticket id in code**: not in a comment, a docblock, a test name or a string. End-to-end
  specs organised by ticket are the one exception.
- **Never commit commented-out code**, or a left-behind debug print or debugger statement.
- **A suppression directive carries its reason.** A bare directive is a finding.
- **Tests are code**, with the same rules.

Load the `code-comments` skill before writing or reviewing a comment, a docblock or a test name.
