# Addi PR automation — gold standard

**Status:** canonical (Rosetta + consumer orgs)
**Merge authority for human-Approved Addi PRs:** GitHub Actions workflow
`Addi merge on Approve` (`.github/workflows/addi-merge-on-approve.yml`)
when that workflow is **active** and `ADDI_MERGE_ON_APPROVE=true`. An
explicitly disabled workflow is a local `gh` merge as Addi. Unknown
workflow state is not disabled.

This document reconciles overlapping PR automation so agents and humans know
which path owns what.

## Decision table

| Situation                                                                 | Owner                          | Mechanism                                                                       |
| ------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------- |
| Human **Approves** an **Addi-authored** topic PR; checks green; mergeable; workflow `state` is `active` and `ADDI_MERGE_ON_APPROVE=true` | **GHA (gold)** | `addi-merge-on-approve.yml` merges as Addi. The watch does not `gh pr merge`. |
| Same, but workflow `state` is `disabled_manually`, `disabled_inactivity`, or `disabled_fork` | **Agent / `pr-approve-watch`** | Local `gh pr merge` as Addi on the approval callback. Approving review `commit_id` equals current `headRefOid`, required checks green, review threads triaged. Do not re-enable, dispatch, or `--admin`. |
| Workflow state unknown (lookup failed, missing workflow, empty, unrecognized, or `deleted`) and the variable is `true` or unknown | **Neither** | Unknown workflow state is not disabled. Do not local-merge. Report and stop. |
| Variable confirmed not `true` (active or unknown workflow state) | **Agent / `pr-approve-watch`** | Legacy local `gh pr merge` as Addi. The job is off. Same head, required checks, review threads, and no `--admin`. |
| Active workflow + variable `true`, and the PR touches `specs/**/phase-*-spec.md` still `status: Draft` | **GHA (gold)** | Before merge, flip script pushes `Draft → Approved` as Addi (DCO, conventional) |
| Active workflow + variable `true`, after merge of a PR that touched `specs/**/phase-*-spec.md` | **GHA (gold)** | Emit `repository_dispatch` type `sdlc-run-launch` (exactly once per merge SHA) |
| Active workflow + variable `true`, but `mergeable=CONFLICTING` | **GHA + Agent** | GHA comments only (no force-merge). **Agent** merges/rebases onto base, pushes |
| Stacked PR (`pull.stack` set), Approved + mergeable, workflow active and variable `true` | **GHA (gold)** | `PUT .../merge-async` with `merge_method=merge` (sync `gh pr merge` fails) |
| Stack blocked because a **lower** PR is CONFLICTING                       | **Agent / human**              | Fix bottom-up; GHA comments only — does not auto-resolve conflicts              |
| Human **Requests changes**                                                | **Agent / `pr-approve-watch`** | Fix, push, reply; **do not merge** until Approve                                |
| Review-comment triage (Copilot / human threads)                           | **Agent / `pr-approve-watch`** | Reply + resolve; GHA does not triage comments                                   |
| Agent opens a PR                                                          | **Addi identity**              | `addi-github-identity` / `addi-authorship` — activate App before `gh pr create` |
| Consumer **Jira ticket → code → PR → merge** (no human Approve)           | **`process-ticket.yml`**       | Separate automation; keep. Not replaceable by merge-on-approve                  |
| Consumer merge to `build-env/dev` → Jira Done                             | **`ticket-done-on-merge.yml`** | Keep. Orthogonal                                                                |
| Consumer promote / deploy                                                 | **deploy / promote workflows** | Keep. Orthogonal                                                                |

## What is deprecated / demoted

| Old pattern                                                                   | New rule                                                                                                                   |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| IDE `pr-approve-watch` **merges** on Approve when the workflow is `active` and `ADDI_MERGE_ON_APPROVE=true` | **Do not merge from the watch.** GHA merges. An explicitly disabled workflow is the local Addi merge, not a reason to re-enable Actions. Unknown workflow state is not disabled. |
| Relying only on `pull_request_review` Actions delivery                        | Treat as best-effort. Prefer App webhook → `repository_dispatch` (`addi-merge-on-approve`)                                 |
| Ambient human `gh pr create` for agent work                                   | Forbidden — see authorship rules                                                                                           |

## Disabled workflow fallback

`ADDI_MERGE_ON_APPROVE=true` does not merge a PR when Actions will not run
the workflow. Read state before choosing a merger:

```bash
gh api repos/{owner}/{repo}/actions/workflows/addi-merge-on-approve.yml --jq .state
```

| `state` | Meaning |
| --- | --- |
| `active` | Workflow can run. With the variable exactly `true`, GHA merges. |
| `disabled_manually`, `disabled_inactivity`, `disabled_fork` | Explicitly disabled. Local `gh pr merge` as Addi on the approval callback. |
| anything else, including a failed lookup and `deleted` | Unknown. Unknown workflow state is not disabled. |

The variable is the repo `ADDI_MERGE_ON_APPROVE`, otherwise the org variable.
Only the exact value `true` enables GHA. A failed lookup is unknown, not
false. An explicitly disabled workflow still uses the local merge when the
variable is `true` or unknown, because GHA will not run. Do not
`gh workflow enable`, `workflow_dispatch`, or `repository_dispatch` to
wake it, and do not pass `--admin`.

Local merge (disabled workflow or variable confirmed not `true`):

- Activate Addi. Do not merge with a human token.
- An `APPROVED` review has `commit_id` equal to the current `headRefOid`.
- Required status checks on that head are success. If the branch lists no
  required checks, every `statusCheckRollup` check is success and none are
  pending.
- Review threads are triaged. Unresolved actionable threads block the merge.
- Stacked PRs use a merge commit, never squash.

Spike notes and historical troubleshooting remain in
[`addi-merge-on-approve-spike.md`](./addi-merge-on-approve-spike.md).

## Triggers (reliability order)

Inbound (start merge-on-approve):

1. **`repository_dispatch` type `addi-merge-on-approve`** — preferred.
   Payload: `{ "pr_number": <n> }`. Emitted by the Addi App **webhook bridge**
   (`team-setup/addi-merge-webhook/`) when it receives `pull_request_review`
   with `state=approved`.
2. **`workflow_run`** on successful `CI` / `PR Checks` — retries Approved Addi
   PRs after green checks (Approve-then-CI).
3. **`pull_request_review` / `submitted`** — best-effort; sometimes does not
   start a run.
4. **`schedule` every 10 minutes** — last-resort poll (GitHub may delay or skip
   schedules on quiet repos).
5. **`workflow_dispatch`** with `pr_number` — manual / proof.

Outbound (after a successful spec-PR merge):

6. **`repository_dispatch` type `sdlc-run-launch`** — emitted by this workflow
   (not an inbound trigger). See [Spec run-launch signal](#spec-run-launch-signal-after-merge)
   for payload schema, exactly-once semantics, and intended consumer.

### Spec status flip (before merge)

When the Approved PR includes `specs/**/phase-*-spec.md` still at
`status: Draft`, the merge job runs this sequence with no human step between
Approve and merge:

1. **Detect** — read-only PR file list + path filter (non-spec PRs stop here:
   no clone, no `node`, prior merge path byte-identical).
2. **Flip commit** — clone, extract `team-setup/scripts/flip-spec-status.mjs`
   from the **trusted default-branch HEAD** (never the PR head), check out the
   PR branch, rewrite only `status: Draft` → `Approved`, push as Addi
   (`docs(spec): approve SPEC-… on human Approve`, DCO-signed).
3. **Head re-pin** — wait until `headRefOid` matches the flip SHA.
4. **Checks → merge** — existing statusCheckRollup wait, then squash /
   merge-async as before.

Tests: `node --test team-setup/scripts/flip-spec-status.test.mjs`.

### Spec run-launch signal (after merge)

After merge-on-approve merges a PR whose diff includes
`specs/**/phase-*-spec.md`, the job emits a `repository_dispatch` so a
downstream consumer can start `sdlc-workflow run` without a chat "proceed":

| Field                      | Value                                                                               |
| -------------------------- | ----------------------------------------------------------------------------------- |
| `event_type`               | `sdlc-run-launch`                                                                   |
| `client_payload.specPaths` | `string[]` — every `specs/**/phase-*-spec.md` path in the merged diff (non-removed) |
| `client_payload.mergedSha` | `string` — merge commit OID                                                         |
| `client_payload.prNumber`  | `number` — merged PR number                                                         |

**Exactly-once (success-marker dedup):** dedup by `mergedSha`. The workflow
reads `sdlc-run-launch` commit statuses on the merge SHA (pagination-safe
line count) and passes the SHA to the planner via `--emitted-sha` **only
when a `state=success` marker exists**; the planner owns the noop decision.
Emission is claim (`pending`) → dispatch → `success`. Pending/failure
claims never suppress re-emission, so an attempt that dies mid-flight is
retried automatically by the normal `MERGED`/schedule re-entry — no
operator status surgery required. The one unavoidable duplicate window
(job dies between a successful dispatch POST and the `success` write) is
tolerated by contract: **consumers must dedup launches by
`client_payload.mergedSha`** (idempotent launch intake). Non-spec merges
never POST.

**Intended consumer:** PRD-0020 event daemon (watch kinds `workflow-run` /
`issue-state`) launches `sdlc-workflow run` for the approved spec. Until that
daemon ships, operators can observe the launch record via
`gh api /repos/{owner}/{repo}/dispatches` consumers; the continuity daemon's
poll loop is documented to treat this signal as the run-start cue.

Planner tests: `node --test team-setup/scripts/emit-sdlc-run-launch.test.mjs`.

## Credentials

Each org has **its own** Addi GitHub App (separate Client ID + PEM). Do not
cross-wire Rosetta credentials into consumer-org Actions (or the reverse).

| Name                    | Kind     | Purpose                                                                                         |
| ----------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `ADDI_CLIENT_ID`        | variable | Org Addi App Client ID (`client-id` for `create-github-app-token@v3`; also preferred JWT `iss`) |
| `ADDI_APP_PRIVATE_KEY`  | secret   | Matching org Addi App PEM                                                                       |
| `ADDI_MERGE_ON_APPROVE` | variable | `true` to enable the job                                                                        |
| `ADDI_MERGE_ANY_AUTHOR` | variable | optional test override                                                                          |

| Org                | App slug / bot login                         | Local activate                                 | Org Actions vars/secrets                  |
| ------------------ | -------------------------------------------- | ---------------------------------------------- | ----------------------------------------- |
| Rosetta-Foundation | `rosetta-s-addi-m` → `rosetta-s-addi-m[bot]` | `~/.config/rosetta/github-app-activate.sh`     | `ADDI_CLIENT_ID` + `ADDI_APP_PRIVATE_KEY` |
| Consumer org       | `addi-m` → `addi-m[bot]`                     | `~/.config/<workspace>/github-app-activate.sh` | same **names**, consumer App values       |

Author logins accepted by the workflow: `app/addi-m`, `addi-m[bot]`,
`app/rosetta-s-addi-m`, `rosetta-s-addi-m[bot]` (and bare slug forms).

**Not the same as** consumer-specific credentials used by `process-ticket.yml`
(Jira → agent → auto-merge). Keep both; merge-on-approve only handles human
Approve of Addi topic PRs.

## Webhook bridge (required for reliable Approve delivery)

GitHub App webhooks cannot start Actions by themselves. Run
`team-setup/addi-merge-webhook` behind an AWS Lambda Function URL and deliver
**`pull_request_review`** events to it.

**Preferred delivery (current):** org webhooks created by the Addi App
installation (`organization_hooks: write`) — App webhook config stays 404
until “Active” is toggled in the App settings UI.

| Org                | Webhook path        |
| ------------------ | ------------------- |
| Rosetta-Foundation | `/webhook/rosetta`  |
| Consumer org       | `/webhook/consumer` |

Bridge duties:

1. Verify `X-Hub-Signature-256` with the per-tenant webhook secret.
2. On `pull_request_review` + `action=submitted` + `review.state=approved`,
   mint an installation token and
   `POST /repos/{owner}/{repo}/dispatches` with
   `event_type=addi-merge-on-approve` and `client_payload.pr_number`.

Deploy: `cd team-setup/addi-merge-webhook && bun run deploy`
(see `team-setup/addi-merge-webhook/README.md`).

Production Function URL: configure the consumer deployment endpoint.

## Consumer org vs Rosetta

|                     | Rosetta-Foundation                         | Consumer org                                              |
| ------------------- | ------------------------------------------ | --------------------------------------------------------- |
| App                 | `rosetta-s-addi-m` / `addi-m`              | `addi-m`                                                  |
| Activate            | `~/.config/rosetta/github-app-activate.sh` | `~/.config/<workspace>/github-app-activate.sh`            |
| Pilot repos         | `rosetta_dev-scripts`                      | `rosetta_dev-scripts`, then `consumer-app`                |
| Default branch      | `main`                                     | admissions: `build-env/dev` (workflow is branch-agnostic) |
| Extra PR automation | —                                          | Keep `process-ticket` / `ticket-done-on-merge` / deploy   |

## Rollout checklist (per org)

1. Set org (or repo) `ADDI_CLIENT_ID`, `ADDI_APP_PRIVATE_KEY`,
   `ADDI_MERGE_ON_APPROVE=true`.
2. Land `addi-merge-on-approve.yml` on the repo default branch.
3. Deploy webhook bridge (`bun run deploy` in `addi-merge-webhook`); ensure org
   hooks for **Pull request reviews** point at `/webhook/{rosetta|consumer}`.
4. Update agent rules via team-setup so `pr-approve-watch` does not merge when
   the workflow is active and `ADDI_MERGE_ON_APPROVE=true`. When the workflow
   is explicitly disabled, the watch merges locally as Addi and does not
   re-enable or dispatch it. Unknown workflow state is not disabled.
5. Proof: Addi PR → Approve → merge as Addi without manual `workflow_dispatch`.

## Idle approval handling on macOS

The opt-in LaunchAgent handles new approval events even after the chat turn
ends. It does not call a model or reopen a session. Start the usual
`pr-approve-watch` for each PR. The watcher emits the notification. The
LaunchAgent reads the persistent inbox every 30 seconds when the user is
logged in and the Mac is awake. It checks both pending and consumed events
so a chat stop hook can drain the same inbox independently. The original
installation time excludes old events. Reinstalling keeps the same cutoff.

From this repository, install the reviewed copy with

```sh
bash team-setup/scripts/install-idle-approval.sh /absolute/path/to/rosetta GITHUB_LOGIN
```

Use Python 3.9+ at `/usr/bin/python3`, Homebrew gh at `/opt/homebrew/bin/gh`
and the operator's `~/.config/rosetta/github-app-activate-openssl.sh`.
An installation grants ongoing local merge authority for clean watched
Addi PRs approved by that human in Rosetta-Foundation's rosetta_cli,
rosetta_dev-scripts, rosetta_docs, rosetta_wayfinder and rosetta_chronicle.
Only same-repository PRs targeting main qualify. The job ignores wake prompt
text. GitHub supplies the App identity, PR author, latest human approval on
this commit, workflow ownership, classic branch requirements, rulesets and
checks. Only complete results with successful checks can pass. Enabled
merge-on-approve stays with Actions. Explicitly disabled workflows allow
local merging. Otherwise the job requires a confirmed non-true variable
or confirmed absence from both repository and organization lists.

The job rechecks GitHub and uses `gh pr merge --merge --match-head-commit`
without administrative override. It confirms the merge before acknowledging
a pending event. A clean main checkout with the expected SSH origin can
fast-forward. Dirty or feature checkouts stay untouched. A failed local
sync is recorded separately from the merge. Changes requested, nonempty
review bodies, general PR comments and unresolved threads require live
triage. Use the normal agent review process for those PRs. The job does
not implement spec promotion, dispatch, stack handling or conflict repair.

Receipts, activity.log and errors.log live in
`~/.local/share/rosetta/idle-approval`. Check the LaunchAgent and pause
new work there with

```sh
launchctl list org.rosetta.idle-approval
cd ~/.local/share/rosetta/idle-approval
touch PAUSE
```

Allow in-flight calls to settle. Remove PAUSE to resume. To stop and
uninstall the job, run the following. Local receipts are retained.

```sh
launchctl bootout "gui/$(id -u)/org.rosetta.idle-approval"
rm "$HOME/Library/LaunchAgents/org.rosetta.idle-approval.plist"
```

Run offline tests from `team-setup/scripts` with
`python3 -m unittest test_idle_approval`. For a non-mutating GitHub check
run `/usr/bin/python3 -I idle_approval.py --check` in the installed directory
while the job is unloaded. Checks process only eligible new events due for
a retry. They never merge or acknowledge.
