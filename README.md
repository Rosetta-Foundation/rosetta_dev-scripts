# rosetta_dev-scripts

CLI to bootstrap and maintain the **Rosetta** workspace. Clones all repos, creates the directory
structure, and lays down **Claude Code + Cursor Agent/CLI** configuration so contributors can use
either (or both) AI coding agents with the same architecture rules and git conventions.

Rosetta is an AI-native engineering knowledge platform — a shared memory layer for people, projects,
and AI. Chronicle is the memory; Wayfinder is the guide.

This repo hosts three workspace packages:

- [`team-setup/`](./team-setup) — the bootstrap + maintenance CLI described below.
- [`actions-run-list/`](./actions-run-list) — loopback run list for local CI and
  deploy progress. One process per workspace instance, with its own port, data
  directory, and token. Runs are grouped by repository. It does not use GitHub
  Projects and does not replace hosted GitHub Actions. See its
  [README](./actions-run-list/README.md).
- [`sdlc-workflow/`](./sdlc-workflow) — PRD-0011 full-loop SDLC automation: decompose a
  PRD into an implementation spec, then execute the Approved spec end to end — parallel
  task worktrees, five machine gates, auto-merge on green, sandbox deploy, Chronicle
  artifacts, and a generated closeout PR that ticks the spec from recorded verdicts. A
  human approves the spec and smokes the sandbox; the rest is machine-owned. See its
  [README](./sdlc-workflow/README.md) for the engine and
  [`rosetta_docs/architecture/sdlc/`](https://github.com/Rosetta-Foundation/rosetta_docs/tree/main/architecture/sdlc)
  for the architecture reference with diagrams.

## Why Use Team Setup?

Team Setup gives every engineer a consistent, batteries-included agent environment from day one.
Instead of each person configuring their own rules, permissions, and workflows, everyone gets the
same guardrails — whether they work in Claude Code, Cursor Agent, or the Cursor CLI.

### What You Get

- [Unit coverage verification](sdlc-workflow/docs/coverage.md) checks production files, critical paths, changed code and regressions against the merge base.

**Bridge discovery** — Bootstrap installs the Bridge from the CLI prototype.
Generated workspace instructions explain how to check
the current MCP worker route before delegation. Setup does not activate a
worker account or send a paid request.

To opt in to routine coding delegation, set `workspace` to the absolute
workspace root, `cursorTeamId` to the numeric Cursor team ID, and
`delegateByDefault` to `true` in `~/.config/rosetta/bridge-delegation.json`.
This is an agent instruction. It does not change launcher defaults or bypass
host permissions. Cursor overages can apply. Say `local-only` for a single
request or set the flag to `false` to disable the preference.

**Dual agent support** — Workspace root gets:

- `CLAUDE.md` + `.claude/` (settings, slash commands, rules, skills) for Claude Code
- `AGENTS.md` + `.cursor/cli.json` + `.cursor/rules/*.mdc` + `.cursor/skills/` for
  Cursor Agent/CLI (rules/commands are mirrored from `.claude/` so content does
  not drift; skills ship under both `.claude/skills/` and `.cursor/skills/`)

**Idle approval handling on macOS** — An optional [Foundation LaunchAgent](team-setup/docs/addi-pr-automation-standard.md#idle-approval-handling-on-macos)
checks new watcher notifications against GitHub while chat is idle. Installation
is separate from team setup and requires a named human reviewer.

**Optional personal agent profiles** — The generated `AGENTS.md` explains how
to add your own local profile at the workspace root for Cursor CLI or the Grok
Build TUI. Team setup ships no profile and preserves yours on `update-config`.

**Enforced architecture** — Handler / Service / Repository + InversifyJS for all TypeScript, via
`.claude/rules/architecture-hsr.md` and the mirrored `.cursor/rules/architecture-hsr.mdc`.

**Automated PR lifecycle** — Push, open a PR, and let the agent handle the rest:

- Automatic Copilot review processing: reads comments, fixes valid issues, replies with commit SHAs, resolves threads
- Automatic CI checks monitoring: detects failures, reads logs, diagnoses and fixes issues, re-pushes — loops up to 3 times before escalating to a human
- Both cycles run in parallel after every push

**Enforced commit conventions** — Conventional Commits via husky `commit-msg` in **every**
Rosetta repo listed in the [directory structure](#directory-structure-after-setup).

- Automatic ticket scope extraction from branch names (e.g. `f/PROJ-123-foo` produces `feat(PROJ-123): ...`)
- Consistent types: `feat`, `fix`, `chore`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `revert`
- Breaking change notation with `!` suffix
- **Default: no commits on `main`** — use `f/` / `b/` + PR. Exceptions (foundation bootstrap,
  emergency hotfix) require explicit human authorization; see workspace `CLAUDE.md`.

**Safe-by-default permissions** — Pre-configured allow/deny lists for Claude (`.claude/settings.json`)
and Cursor CLI (`.cursor/cli.json`) so agents can:

- Read, edit, and write files freely (except secrets like `.env`)
- Run git, bun, node, gh CLI commands without prompting
- Never force-push, `reset --hard`, or `rm -rf` critical paths

**Web appearance** — [System, Light and Dark](team-setup/templates/root/.claude/rules/code-style.md#web-appearance) are standard across web products. System follows the device until the visitor chooses an override.

**Shared code style rules** — [Strict TypeScript](team-setup/templates/root/.claude/rules/code-style.md) is required for application source, including browser code. The rule covers build and CI checks and documents exceptions for tools and generated assets. See the [December 2026 repository audit](team-setup/docs/typescript-audit-2026-12-28.md).

**Slash commands / agent prompts out of the box:**

- Claude Code: `/review`, `/add-repo`, `/sdlc-status` under `.claude/commands/`
- Cursor: matching `command-review` / `command-add-repo` / `command-sdlc-status`
  rules under `.cursor/rules/` — ask the agent to follow them
- Skills: `sdlc-prd-progress` (PRD/spec shadow-run scorecard — where a PRD is in
  `sdlc-workflow` implementation) and `pr-approve-watch` (Approve or Request
  changes wake + review-comment triage; GHA merges when `addi-merge-on-approve`
  is active and `ADDI_MERGE_ON_APPROVE=true`; local Addi merge when that
  workflow is explicitly disabled — `disabled_manually`,
  `disabled_inactivity`, or `disabled_fork` — on the current `headRefOid`
  with required checks and review threads, no re-enable and no `--admin`).
  Unknown workflow state is not disabled. Copies ship under
  `.cursor/skills/` and `.claude/skills/`

**Multi-repo workspace** — One bootstrap gives you:

- All Rosetta repos cloned into a flat workspace
- VS Code / Cursor multi-root workspace file (`all.code-workspace`)
- Root agent docs so Claude Code and Cursor understand the full landscape

### Adapting for Another Workspace

The setup is template-driven. To adopt this for a different workspace:

1. Fork this repo
2. Edit `team-setup/src/config/shared.json` (org, baseDir, `flatRepos`) and `tracks/default.json`
3. Replace `team-setup/templates/` content with your conventions
4. Update the `gotor` alias name/marker/path in `team-setup/src/index.ts` and `ORG`/`REPO`/`DEST` in `bootstrap.sh`
5. Your team runs the same one-line bootstrap

Agent docs, rules, commands, and settings are version-controlled files — refresh with `update-config`
when templates change.

---

## New Team Member Setup

### Prerequisites

- Apple developer tools and [Homebrew](https://brew.sh/)
- [GitHub CLI](https://cli.github.com/) — `brew install gh`; run `gh auth login` only if needed (`gh auth`)
- [Node.js 24.12+](https://nodejs.org/) — `brew install node`
- [Bun 1.3+](https://bun.sh/) — `brew install oven-sh/bun/bun`
- Python 3.9+ — `brew install python`
- [fzf](https://github.com/junegunn/fzf) (optional) — `brew install fzf` (for the legacy `gotor` alias)
- **At least one AI agent:** Codex, Claude Code, and/or Cursor Agent CLI

`bootstrap.sh --install-tools` requires Apple developer tools and Homebrew and installs any of git, gh, python3, Node.js >= 24.12, and Bun >= 1.3 that are missing. If no agent is present it installs Codex. It starts interactive `gh auth login` only if needed.

### One-line bootstrap

From a fresh checkout:

```bash
bash bootstrap.sh --install-tools
```

Before `gh` exists:

```bash
curl -fsSL -o bootstrap.sh https://raw.githubusercontent.com/Rosetta-Foundation/rosetta_dev-scripts/main/bootstrap.sh && bash bootstrap.sh --install-tools
```

- `bootstrap.sh [DEST] [--install-tools] [--personal] [--org ORG]` clones this repo into `DEST/rosetta_dev-scripts` (default `~/projects/rosetta`), then runs `team-setup/scripts/bootstrap_workspace.py`.
- The Python bootstrap clones the flat repos from `team-setup/src/config/shared.json` on their default branches, which are not pinned, always including `Rosetta-Foundation/rosetta_cli`.
- It installs Bun dependencies from a frozen `bun.lock` only, builds the CLI and Bridge, stages `update-config` in a temporary directory, and installs only missing config files.
- It copies `./rosetta` launcher files to the workspace root and checks `./rosetta hosts`.
- Local exclusions include credentials, personal profiles, private handoffs, sign-ins, background jobs, delegation preference, and uncommitted state.
- It does not pull existing clones.
- `--personal` clones an existing private Chronicle only.
- `--org ORG` clones this repo from a fork.

New Mac bootstrap from this repo:

```bash
bash bootstrap.sh --install-tools
```

Optional `--personal` clones an existing private Chronicle:

```bash
bash bootstrap.sh --install-tools --personal
```

From a checkout already inside the destination:

```bash
bash ~/projects/rosetta/rosetta_dev-scripts/bootstrap.sh ~/projects/rosetta
```

To use a custom destination instead of `~/projects/rosetta`:

```bash
curl -fsSL -o bootstrap.sh https://raw.githubusercontent.com/Rosetta-Foundation/rosetta_dev-scripts/main/bootstrap.sh && bash bootstrap.sh ~/work/rosetta
```

> Legacy `bun run dev -- setup` in `team-setup/` also clones repos and overwrites configs, and can create a personal Chronicle and register hooks, in addition to the `gotor` alias. Bootstrap never prints the alias or installs hooks. New Mac bootstrap is the one-line command above.

### After bootstrap

Optional manual preview:

```bash
./rosetta chat --host codex --dry-run
```

If you want the `gotor` alias, run `bun run dev -- shell-alias` in `team-setup/` if desired.

**Cursor:** open `~/projects/rosetta/all.code-workspace` (or the folder) → Agent (`Cmd+I`), or from
the root run `agent`.

**Claude Code:** open the same workspace root as usual.

To opt into a personal profile for the terminal, follow **Optional personal
agent profile** in the generated workspace `AGENTS.md`. Keep the profile
above the cloned repos so it stays out of their Git history.

## Local CI

Hosted CI in `.github/workflows/ci.yml` remains the merge gate. From this
repo root, run the same checks locally:

```bash
bash scripts/local-ci.sh
```

Set `LOCAL_CI_WORKERS` to 1–4 to bound the Jest workers in each suite.
The default is 2. Checks run in their existing order. The local writer
keeps [run history](actions-run-list/README.md) while the dashboard is stopped.

The script exits with the failing check's status. Telemetry to the run list
is best-effort and does not change that exit code. Start the list with
`bun run --filter actions-run-list start` and open the loopback URL it
prints. `ACTIONS_RUN_LIST_TELEMETRY=0` skips telemetry.

## Commands

Run `bash scripts/verify-coverage.sh origin/main HEAD` from this repository after committing your changes. See [coverage](sdlc-workflow/docs/coverage.md) for the portable `sdlc-workflow coverage` command.

Once bootstrapped, all commands run from inside `rosetta_dev-scripts/team-setup/`:

### `setup`

Legacy command that also clones repos, overwrites configs, can create a personal Chronicle, and registers hooks, in addition to the `gotor` alias. Bootstrap never prints the alias or installs hooks. New Mac bootstrap uses `bootstrap.sh`.

```bash
bun run dev -- setup

# Custom base directory
bun run dev -- setup --base-dir ~/work/rosetta

# Skip cloning (structure + config only)
bun run dev -- setup --skip-clone

# Skip bun install
bun run dev -- setup --skip-install
```

### `update-config`

Refresh agent config files (`CLAUDE.md`, `AGENTS.md`, `.claude/`, `.cursor/`) from templates without
re-cloning. Run this when templates are updated.

```bash
bun run dev -- update-config
```

### `verify`

Health check — confirms repos are cloned and Claude + Cursor config files exist.

```bash
bun run dev -- verify
```

### `tracks`

List available track configurations.

```bash
bun run dev -- tracks
```

### `shell-alias`

Print the `gotor` shell alias.

```bash
bun run dev -- shell-alias
```

## Directory Structure After Setup

```
~/projects/rosetta/
├── CLAUDE.md                    (shared agent brief — Claude Code + Cursor)
├── AGENTS.md                    (Cursor-oriented map; points at CLAUDE.md)
├── .claude/                     (Claude settings, commands, rules, skills)
├── .cursor/                     (Cursor cli.json, skills/, mirrored rules)
├── all.code-workspace           (generated — open in VS Code or Cursor)
├── rosetta                      (root launcher)
├── bridge                       (symlink to rosetta_cli/prototype/bridge)
├── rosetta_dev-scripts/         (this repo)
├── rosetta_cli/                 (cloned — CLI)
├── rosetta_docs/                (cloned — PRDs, ADRs, docs, shared assets)
├── rosetta_chronicle/           (cloned — memory engine)
├── rosetta_wayfinder/           (cloned — knowledge guide)
├── rosetta_ready_room/          (cloned — conversation app with optional AI assistants)
└── rosetta_chronicle_<you>/     (bootstrap --personal clones an existing private ledger)
```

The shared repositories in `team-setup/src/config/shared.json` under `flatRepos` are cloned
side by side at the workspace root. [Ready Room](https://github.com/Rosetta-Foundation/rosetta_ready_room)
includes the application and sandbox infrastructure. Cloning it does not start a session,
connect an assistant or deploy cloud resources.

Cross-cutting artifacts (PRDs, ADRs, vision, shared assets) live
in the versioned **`rosetta_docs`** repo. `tracks/default.json` no longer defines any doc `projects`.

### Personal Chronicle

Only legacy setup provisions a **private, per-person Chronicle repository** under the **user's own GitHub
account**, named from the login of the currently authenticated `gh` user (e.g.
`example-user/rosetta_chronicle_example-user`). It is created **private**, so only the owner can
see it, reflecting the platform value _"private by default, shared by intention"_ (see
`rosetta_docs/docs/FOUNDATIONS.md` and `rosetta_docs/architecture/ADR-0002`).
Bootstrap `--personal` only clones an existing private ledger; it does not create one.

The personal chronicle belongs to the person, not the org: your memory must survive leaving any
organization (ADR-0005's exit test). This also makes onboarding non-engineers simple — create or
sign into a free GitHub account (free accounts include unlimited private repos), run
`gh auth login`, then run setup.

**Legacy:** chronicles provisioned by earlier versions live under the org
(`<org>/rosetta_chronicle_<you>`). Setup still finds and clones them, and prints the
`gh api …/transfer` command to move ownership to your account when you're ready.

`CHRONICLE_REPO` is one human ledger. A later workspace `setup` does **not** retarget it to a newly
cloned path, and does **not** clone a second `rosetta_chronicle_<you>` when the shared env already
points at a live checkout — that workspace gets a symlink to the existing ledger instead.
`CHRONICLE_PROJECT` still follows the workspace being set up (hooks prefer the session cwd when they
can).

Full `setup` (not `--skip-clone`) also:

- Writes `~/.config/rosetta/chronicle.env` (`CHRONICLE_REPO` / `CHRONICLE_PROJECT`)
- Registers the Claude Code Stop hook in `~/.claude/settings.json`
- Registers Cursor `sessionStart` + `stop` hooks in `~/.cursor/hooks.json`

Session append is fully supported for both Claude Code and Cursor Agent/CLI: Chronicle reads Cursor
transcripts from `~/.cursor/projects/` and session metadata from `~/.cursor/chats/`, so live capture
and `chronicle backfill` cover both tools. A marker-based catch-up sweep also runs in the background
on Cursor session start (at most once a day), healing recent days — late session titles, sessions
that ended without a stop event — and covering any gap since the last successful sweep, so even a
weeks-long absence backfills automatically on your first session back.

## Adding a New Repo

1. Add an entry to `flatRepos` in `team-setup/src/config/shared.json` (or use `/add-repo <url>` / the Cursor `command-add-repo` rule)
2. Run `bun run dev -- update-config` to regenerate config
3. Run `bun run dev -- setup --skip-install` to clone it
4. Commit and push so teammates get it on their next pull

### Mixing orgs (per-repo `org` override)

`shared.json` has a workspace-level `org`, but each entry in `flatRepos` /
`sharedRepos` (and track `repos`) may set an optional `"org"` field. The cloner
resolves `repo.org ?? shared.org`, so a forked adopter workspace can clone
Rosetta-Foundation engine repos and its own app repos side by side without
forking the engine:

```json
{
  "org": "Acme-Corp",
  "flatRepos": [
    {
      "name": "rosetta_chronicle",
      "ghRepo": "rosetta_chronicle",
      "org": "Rosetta-Foundation",
      "label": "Chronicle — Memory Engine"
    },
    {
      "name": "acme_app",
      "ghRepo": "acme_app",
      "label": "Acme App"
    }
  ]
}
```

## Implementation Specs

`specs/` holds implementation specs (one folder per PRD, one file per rollout
phase) for capabilities whose implementation lands in this repo — format and
lifecycle per
[ADR-0008](https://github.com/Rosetta-Foundation/rosetta_docs/blob/main/architecture/ADR-0008-implementation-spec-format.md).
A spec's `status: Draft → Approved` flip is the human gate before
implementation begins.

## Keeping This README Current

When making changes to the tool, update this README in the same commit:

| Change                        | What to update               |
| ----------------------------- | ---------------------------- |
| New repo added to `flatRepos` | Directory Structure          |
| New CLI command or flag       | Commands section             |
| New feature or behavior       | What You Get section         |
| Workspace layout changes      | Directory Structure          |
| Agent-tool support changes    | Prerequisites + What You Get |

The directory structure in this file must mirror the `flatRepos` in
`team-setup/src/config/shared.json`.

## License

[Apache-2.0](LICENSE) — Copyright 2026 Rosetta Foundation.
