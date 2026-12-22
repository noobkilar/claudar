# A workstation installer people keep running

How a team of about fifteen developers sets up a machine for a dozen repos, a Docker stack and a
shared Claude Code layer, with one command, on Linux, WSL and macOS. The principles below came out
of what broke; each one says what it prevents.

## One command, and it sets up nothing itself

A new developer clones one repo (the one that owns the local stack) and runs its `setup.sh`.
That script **orchestrates, it does not implement**: every project keeps its own installer, because
each is the only place that knows its own setup. The entry point's job is order and visibility:

1. third-party tooling (package manager installs, CLIs)
2. verify what step 1 installed, and say what is still missing
3. credentials, the ones only a human can produce
4. clone the repos, and bring the existing ones up to date
5. the shared Claude layer (rules, skills, hooks), from the repo that owns it
6. start the stack
7. test tooling

Copying another project's setup into the entry point creates a second source of truth, and the
drift only shows on a new workstation: the one machine nobody is watching.

**Own what you fetch, by where its source lives.** A third-party tool is fetched from outside, so
the bootstrap repo installs it, before anything is cloned. A script that ships in a repo is
installed by that repo: a bootstrap that runs before the clone cannot install it.

## It converges, it does not replay

Run it as often as you like. Each step asks the system for its state and applies only the
difference:

| State | Behaviour |
|---|---|
| already done and current | one line, nothing done, nothing asked |
| done but out of date | apply the update, say what changed |
| new since the last run | apply it |
| never done | apply it |

The model is a CLI's self-update ("is there something to update? then do it"), not a wizard. A
developer who re-runs after a pull sees a short list of what moved and nothing else. If they see
the questions they answered last month, they stop running it, and the workstation silently falls
months behind.

**A step that cannot tell whether it is needed cannot claim to be idempotent.** It is only hoping
the operation is harmless.

## Ask a human for one thing only

**A secret nobody else can produce**: a personal API token, a password. Everything else is either
detectable or has a sensible default, and a default belongs in committed config, not in a question.

- Never ask for a value that is already set: read it first.
- Never ask permission for something mechanical (copy a file, create a directory, install a missing
  dependency). A confirmation always answered yes trains people to stop reading.
- A choice that is genuinely theirs is asked once and recorded, including when they keep the
  default; a decline is an answer too. Offer a way back in the output instead of asking again.
- Collect a secret without it touching the shell history or a log: a hidden prompt or a dialog,
  written to a 0600 file under the user's config directory, then **verified against the real API**
  before going further.
- Keep credentials in their own script as well (`setup-secrets.sh [name] [--list]`): a token
  expires far more often than a machine is set up, and "re-run everything" is how it ends up done by
  hand.

## Unattended means never block, not say yes

`--yes` is for CI, a container, a script. It is exported so **every installer in the chain honours
it**, whatever its language: a flag that stops at the first script it meets is a flag that lies.

It cannot invent a secret: that step is reported as outstanding. It must not record a decision on
the developer's behalf, since a recorded choice is never asked again. Where a default would be
destructive or expensive, it takes the safe side.

## Detect from reality, not from a state file

A file drifts; the system is the state.

- Is the stack up? Ask Docker, not a "started" flag.
- Are the shared rules current? Compare the installed files' **content** with the source.
- Is a repo cloned? Look for its `.git`. Is a token set? Resolve it through the code that uses it.

A state file is justified for one thing: a human decision that leaves no trace in the system. Keep
it in the user's config directory, never in the repo, and treat a missing file as "never asked".

## The scripts always come from `main`

**The entry point updates itself.** A developer runs one command and nothing else; "pull first" is
an instruction a human forgets.

- On a clean `main`: fetch, fast-forward only, and if a script changed, `exec` itself again with the
  new version, printing what changed.
- On another branch, with local changes, or on a diverged `main`: leave the checkout exactly as it
  is, and run the setup from a **throwaway worktree of `origin/main`**, still reading the data
  (`.env`, volumes) from the developer's checkout. Nothing is checked out, stashed or merged.
- Offline: run the local version, and say so.
- An environment variable guards the re-exec, so a loop is impossible.

Every outcome prints one line. The skipped update is the one that matters: without the line, a
fix shipped to `main` never reaches that developer, and they cannot tell why it keeps failing.

The same holds for everything it installs. **Compare content, never age**: an installer run from
an old branch must not overwrite newer rules with older ones. Running it from `origin/main` is what
guarantees that.

**Bring the repos along, carefully.** Fetch every repo; fast-forward the ones sitting on a clean
`main`; leave any repo on a feature branch, with uncommitted work or a diverged `main` exactly as
it is, with a line saying which.

## Installed resources, not sibling checkouts

A command that reads `../other-repo/` reads whatever branch that checkout sits on. Shared data is
**installed** next to the commands (`~/.claude/resources/<topic>/`), generated from one source, and
a command stops with a message naming the installer when the file is absent. Adding a resource
means adding a copy step to the installer, and every developer re-runs it.

## Know which PATH your hooks get

A GUI git client or an agent's non-interactive shell does not read `.bashrc`: nvm, volta, bun and
`~/.local/bin` are not there, so a tool looks absent on a machine that has it. Generate a small
`hooks-init.sh` at setup time, from the developer's own shell, listing where each tool the hooks
need lives, and source it from every hook. It serves the hooks' own tools only: never make a hook
run a repo's toolchain, which may pin a different Node per repo.

## Two phases when it also builds an image

If the same installer also prepares a container image, split it by **where each step writes**:

| Phase | Writes | Why |
|---|---|---|
| `--tools` | binaries on the PATH, shell rc lines | the image owns those paths, and the layer is cacheable |
| `--workspace` | the user's config, git hooks, generated files | bind-mounted at run time, so the build's copy would be masked |

No argument runs both, in order. The invariant: the tools phase never touches the workspace paths,
and the workspace phase never needs root.

## Every installer has an uninstaller, tested as a pair

Same repo, mirrored name, mirrored scope. Removal has three grades, set by who produced the thing:

| Grade | Example | Behaviour |
|---|---|---|
| the installer wrote it, re-creatable | rules, commands, generated files | remove, do not ask |
| shared or expensive to rebuild | CLI tools, caches, browsers | ask; unattended skips |
| the developer produced it | tokens | always ask |

Never delete a committed default.

**The round trip is the test**: install, uninstall, install must land on the same checksum, run in
a throwaway container. Running the installer twice and comparing checksums proves it converges and
catches a write the script never announced; the round trip catches the uninstaller that nobody
updated when an install step was added.

## Report the delta, exit usefully

End with what changed and what is still outstanding, **each line carrying the command that fixes
it**. A run that changed nothing says so in one line and exits 0.

Keep a read-only **preflight** beside the installer: it checks every prerequisite, prints what is
missing with its fix (`--todo` for only the open items), and exits with the number of blocking
failures, so CI and agents can branch on it. Prose about prerequisites goes stale in silence; a
check that runs fails loudly.

Steps are numbered and resumable (`--from 4`), and a step that fails stops with the exact command
to resume. A long step shows progress on one redrawn line and hides its output unless it fails.

## Portability is not optional

- `$HOME` and relative paths, never an absolute path or a username.
- Detect the OS and pick the package manager (`apt` on Linux and WSL, `brew` on macOS); never call
  one without that guard.
- Check Docker by asking it (`docker info`), never by looking for a particular daemon or socket.
- Bash 3.2 on macOS: no associative arrays, and an empty array under `set -u` needs
  `${arr[@]+"${arr[@]}"}`.
- Validate on each supported environment before merging a change to the installer.

## Opt-ins come from what is on disk

Optional tools are offered by a menu built from files in the repo (a catalog with each tool's
requirements), never hard-coded in the script. The setup itself never asks about them, except one
deliberate question per interactive run ("show the opt-ins?", default no), because opt-ins change
as the team ships them and that question is how anyone learns they exist.

## Every change is a deployment

A change to the installer, or to anything it copies, reaches a workstation only when its owner
re-runs it. Say so in the commit and wherever the team actually reads, and keep the installer
idempotent so that re-running is never a risk.
