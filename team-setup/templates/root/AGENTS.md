# Rosetta — Agent instructions (Cursor + Claude Code + Codex)

This **Rosetta** workspace is set up for Cursor Agent/CLI, Claude Code, and
Codex, using Chronicle as the engineering memory methodology. From the
workspace root, `./rosetta` hosts the session and the Bridge.

## Canonical brief

Read [`CLAUDE.md`](./CLAUDE.md) first. Cursor Agent and the Cursor CLI load
`CLAUDE.md` automatically; Claude Code does too. Keep that file as the source of
truth for workflow, git conventions, and architecture pointers.

For Chronicle implementation, also read
`rosetta_docs/process/chronicle-build-charter.md` and continue from the private
current-state checkpoint (path in that charter).

## Bridge discovery

For engineering sessions, follow **Rosetta Bridge in a fresh session** in
`CLAUDE.md`. Start from the workspace root with `./rosetta` when using the
launcher. Look for `rosetta_bridge` and use the read-only `get_bridge_info`
before delegating. Tools and account routing are session-specific. No private
history or paid worker probe is needed.
Check `~/.config/rosetta/bridge-delegation.json` for standing delegation
instructions. For an opted-in workspace and verified Cursor team, proactively
delegate suitable engineering tasks to Grok unless the user says local-only.
Keep private context with the lead.

## Tool-specific layout

| Concern              | Claude Code                                                                                                                                       | Cursor Agent / CLI                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Project brief        | `CLAUDE.md`                                                                                                                                       | `CLAUDE.md` + this `AGENTS.md`                                                         |
| Architecture / style | `.claude/rules/`                                                                                                                                  | `.cursor/rules/*.mdc` (mirrored on setup)                                              |
| Permissions          | `.claude/settings.json`                                                                                                                           | `.cursor/cli.json`                                                                     |
| Slash-style prompts  | `.claude/commands/` (`/review`, `/add-repo`, `/sdlc-status`, `/prd-portfolio`, `/sdlc-drop`, `/sdlc-run`, `/watch-pr-approve`, `/watch-stakeholder-verify`, `/write-prd`, `/write-bug-spec`) | Matching `.cursor/rules/command-*.mdc` — ask the agent to follow them                  |
| Agent skills         | `.claude/skills/`                                                                                                                                 | `.cursor/skills/` (e.g. `sdlc-drop`, `pr-approve-watch`, `sdlc-run-supervise`, `stakeholder-verify-watch`) |

## Quick start

**Cursor IDE:** open `all.code-workspace` (or this folder) → Agent (`Cmd+I`).

**Cursor CLI:** from the workspace root:

```bash
agent
# or
agent "summarize the Rosetta repos in this workspace"
```

**Claude Code:** open this folder in Claude Code as usual.

**Codex:** from the workspace root, run `./rosetta` or start Codex in this folder.

You need **at least one** of Cursor Agent/CLI, Claude Code, or Codex to contribute with
AI assistance. Git hooks and Conventional Commits apply regardless of agent.

## Optional personal agent profile

For Cursor CLI (`agent` / `cursor-agent`), create
`.cursor/rules/personal-agent.mdc` at the **workspace root above the cloned
repos**. Put the full text of your own profile below this frontmatter:

```markdown
---
description: Personal conversational profile for this workspace
alwaysApply: true
---
```

For the Grok Build TUI (`grok`), use `.grok/rules/personal-agent.md` with plain
Markdown instead. Use the path for the CLI you run, then start a fresh session
from the workspace root. Neither file is supplied by team-setup; running
`update-config` leaves them alone. Keep personal notes outside the rule, for
example in `.rosetta-local/notes/`, and leave the profile absent if you want
the default behavior. A profile guides conversation; shared engineering rules
still apply.

Keep the profile text stable between requests to make it eligible for prefix
caching. Local storage keeps it out of the team repos, but an active profile
is sent to the model. Actual cache reads depend on the runtime and provider.

## Git defaults

- Branch from up-to-date `main` using `f/` (feature) or `b/` (bug).
- **Do not commit on `main`** unless a human explicitly authorizes a documented exception
  (foundation bootstrap or emergency hotfix — see `CLAUDE.md`).
- **Inbox / direct work is a drop** — see `sdlc-drop` (`/sdlc-drop`): one
  worktree + one PR. `run` / `decompose` stay the spec-task opt-in.
- **Documentation stays synchronized with the engine** — see
  `documentation-sync` (`.claude/rules/documentation-sync.md`). Drift is an
  engineering problem, same class as test drift.
- Conventional Commits are enforced by husky `commit-msg` in every Rosetta repo.
- **No “Made with Cursor” (or similar) in commits or PR descriptions** — see
  `.claude/rules/no-tool-attribution.md` / `.cursor/rules/no-tool-attribution.mdc`.
- **Watched issues drive to resolution** — see `issue-resolve-watch`
  (`/watch-issue-resolve`); arm after taking ownership (recreate as Addi when
  asked).
- **Live-verify PRs redeploy on push** — see `deploy-verify-watch`
  (`/watch-deploy-verify`); arm for auth/multi-SPA/deploy-path PRs so each head
  SHA dispatches a host deploy and wakes for human re-smoke before Approve.
- **PRs and issues as Addi** — activate the workspace GitHub App before
  `gh pr create` / `gh issue create`; never open them as the human `gh` user
  (humans must Approve Addi PRs). See `addi-authorship`.
- **Human PR feedback on the PR** — arm `pr-approve-watch` for Approve **and**
  Request changes (`/watch-pr-approve`). An active `addi-merge-on-approve`
  workflow with `ADDI_MERGE_ON_APPROVE=true` defers to GHA. An explicitly
  disabled workflow (`disabled_manually`, `disabled_inactivity`,
  `disabled_fork`) is a local `gh` merge as Addi on that approval (current
  `headRefOid`, required checks, review threads; no re-enable, no
  `--admin`). Unknown workflow state is not disabled. Prefer GitHub reviews
  over chat for in-flight agent work.
- **Catalog intake; ship same-sitting work as a bundle** — see `work-intake`
  (`/watch-stakeholder-verify` after a sandbox deploy). Issues are the
  ledger. Do not PRD a same-day bundle. Stakeholder smoke lives on Slack
  **Sandbox verify** (publish only; do not poll from a laptop). Slack
  Verified is not GitHub Approve. DEV is **SB**. Operator-linked Slack
  threads get an SB-deploy reply on that thread.
