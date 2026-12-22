## Definition of Done

Every ticket, every repo. Each step blocks the next; there is no "I'll do it in the follow-up".

| # | Step |
|---|---|
| 1 | A ticket and a branch |
| 2 | A spec or plan, carrying the feature-flag verdict |
| 3 | A test plan written from the ticket, before the first line of code |
| 4 | Implementation with unit tests, following the repo's own rules |
| 5 | The flow a user performs, run for real on the local stack, every surface it touches |
| 6 | Docs updated, insight captured, flag provisioned in every environment |
| 7 | The repo's review: every blocking finding fixed, every suggestion fixed or answered |
| 8 | The pull request, with its reviewers |

**Not "the pull request is open"**: steps 3 and 5 happen before it. **Not "my tests pass"**: step 4
is unit tests, step 5 is what a person does. **Not "QA will catch it"**.

Step 5 comes before the review because a reviewer reading a diff cannot see a flow that does not
work.
