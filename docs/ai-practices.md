# Working with Claude Code: practices and tools

What a product team of about fifteen developers settled on after a year of daily Claude Code use,
across a dozen repos. Every practice here exists because its absence cost something measurable.
Most of them are written down as rules, skills and hooks you can pick from: [`practices/`](../practices/README.md).

## The instruction layer

**Rules are short constraints; skills carry the detail.** A rule loads in every session and costs
its length every time. It states what holds today and names the skill that explains why. The long
reasoning, the examples and the edge cases live in the skill, which loads only when it applies.

**Measure the budget, do not guess it.** Instruction files past Claude Code's limit are truncated
without warning, and nothing says which part went. Count the loaded size per repo and keep a ceiling.

**Scope a rule to the files it governs** (`paths:` frontmatter). But `paths:` fires when a matching
file is *read*, never when one is *created*: a plan task that writes a new file must name its rules
explicitly, because nothing will load them.

**Scope a prohibition to where it can be broken**, not to where it is already respected.

**A skill orchestrates; a repo implements.** A cross-repo skill sequences each repo's own skill
and never contains that repo's code.

**Shared data is installed, never read from a sibling checkout.** A command that reads
`../other-repo/` reads whatever branch that checkout sits on, and fails silently when it is behind.

**Install from the main branch, not from the current checkout.** An installer run from an old branch
does not merely miss new rules, it overwrites the current ones. Run it from a throwaway worktree of
`origin/main`.

**Measure what is used, retire what is not.** Count skill and agent invocations from the transcripts.
A skill nobody reaches for still costs its description in every session. One audit removed 56 generic
agents with zero invocations across 557 transcripts.

**No generic persona agents.** A subagent starts with none of the conversation and returns only a
summary. Spawn one when the exploration is large and the conclusion small, not because the task
sounds like a job title.

## Before the code

- **Plan before code.** Check for an existing plan or spec; brainstorm one if there is none. Each
  task lists its files, the rules governing them, and, when it carries logic, the units it splits
  into. A monolith is never written in one sitting: it accumulates when nothing said where the
  lines go.
- **Write the data contract first.** A new or changed endpoint gets its JSON shape in the plan:
  every field, type, nullability, the envelope, and what the client derives itself.
- **Decide the feature flag in writing**, even when the answer is no.
- **Write the test plan before the first line of code**, from the ticket and the code it touches.
- **Search before creating a ticket**, on the symptom, the mechanism and the surface, closed tickets
  included: a closed ticket whose symptom is back is a regression, not a duplicate.
- **Cross-repo work is one master plan plus one sub-plan per repo**, the shared contract owned once.

## While coding

- **Read before editing.** Never edit a file not read in the session.
- **One worktree per ticket, one writer per working tree.** Two sessions in one checkout move a
  branch under each other; `git reset --hard` in a tree someone else holds destroys work with no
  reflog.
- **Never track an integration branch, never fast-forward one onto your work.** A branch born
  tracking `main` pushes to `main`.
- **Re-read HEAD right before amend, rebase, reset or push.** Force only with `--force-with-lease`.
- **Comments say why, never what or how it came to be.** No ticket id in code, no history, a reason
  on every lint suppression.
- **A name is wrong when the code proves it wrong**, not when someone would have picked another.
- **Tests are code**, held to the same rules.

## Finishing

- **Done means the flow a user performs works on the real stack**, not "my tests pass". Unit tests,
  then the end-to-end flow, then review.
- **A local review gate before the merge request**: a reviewer agent per repo, every blocking finding
  fixed or contested with a reason.
- **Weigh an AI reviewer's finding against the code, not against your own tests.** Tests written by
  the author encode the author's design, flaw included.
- **Every AI-authored commit carries a `Co-Authored-By` trailer** naming the model, added by the
  agent and never by a hook (a hook stamps human commits too). Repeat it in the merge request
  description, so a squash keeps it.
- **The tracker follows the work as it happens**, never caught up in a burst at the end.
- **A merged change to something running is not done until the running instance serves it.**
- **Capture the detour in the turn it ends.** An `INSIGHTS/` folder of one-file entries, read when a
  task starts. Saying it in the reply is not capturing it.

## Talking to people

- **A message for someone else is a draft until a human sends it.** Never send on "write to them".
- **Read the state in the turn you write it**: a ticket status, a pipeline, an approval. A fact not
  checked is said as such.
- **One item per line, with its link and a few words of context.** Nobody should open a tab to know
  what a line is about.
- **Write for a senior peer**: the precise term, the trade-off, no tutorial, no assistant tics.

## Secrets and safety

- **A secret never transits the transcript or the shell history.** Collect it through a dialog
  (`claudar-secret`, a desktop prompt) that writes it to a 0600 file; verify by effect, never by
  reading the value back.
- **`sudo` through an askpass helper**, so the agent never sees the password.
- **Every package install goes through a supply-chain firewall** (`sfw npm install`). The shell
  function that does it automatically is not loaded in a non-interactive shell, so the agent adds
  the prefix itself.
- **A write to production through an agent waits for a human click.** Claudar's API tab refuses it.

## Cost

- **On a subscription, cost is quota, not money.** Optimise for not hitting the limit: compact
  command output, avoid re-reading large files, keep watchers infrequent (once a day for a slow
  source, never every twenty minutes overnight).

## Setting up a workstation

One command that converges instead of replaying, asks only for secrets, always runs from `main`,
and has a tested uninstaller: [`installer-practices.md`](installer-practices.md).

## Tools

What each gives, how to add it and what it costs: [`optional-tools.md`](optional-tools.md).

| Tool | What it does for us |
|---|---|
| [Claude Code](https://docs.claude.com/en/docs/claude-code) | the agent, in the terminal |
| Claudar | the local cockpit over every running session (this repo) |
| herdr | runs the Claude Code sessions Claudar drives, one pane each |
| superpowers (plugin) | brainstorming, plans, TDD, systematic debugging, verification before completion |
| context7 (MCP) | current library documentation instead of training-data memory |
| skill-creator (plugin) | writing and testing skills |
| frontend-design (plugin) | deliberate UI choices instead of template defaults |
| mattpocock-skills (plugin) | grilling a plan, domain modelling, TDD, codebase design |
| rtk | rewrites noisy shell commands to compact output, saving tokens |
| graphify | a code knowledge graph queried before grepping a large repo |
| Socket Firewall (`sfw`) | blocks malicious packages at install time |
| Playwright | one pinned browser for end-to-end specs and for validating a page by hand |
| `gh` / `glab` | the forge from the command line, for agents and humans alike |
| whisper (`whisper-ctranslate2`) | local transcription of voice notes |
| MCP connectors | issue tracker, chat, mail, calendar, feature flags, design files, compliance: read by the agent instead of copy-paste |
| Claude artifacts | small shared boards (backlog, skill usage, CI minutes) written by sessions |

The links and the exact plugin ids change; check each tool's own documentation before installing.
