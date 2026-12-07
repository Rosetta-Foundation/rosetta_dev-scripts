# PR Approve watch (default)

When you open a pull request that needs a human proceed signal (especially
Addi / bot-authored PRs), or the user asks you to watch for approval:

- Follow the **`pr-approve-watch`** skill.
- Arm `.cursor/skills/pr-approve-watch/scripts/watch-pr-approve.sh` in the background with agent wake on
  `AGENT_LOOP_WAKE_pr_approve` (fires on Approve **or** Request changes).
- On wake: read `signal`. On **Request changes**: fix/push/reply — **never
  merge**. On **Approve**: triage review comments, then choose who merges
  from the workflow's actual state and `ADDI_MERGE_ON_APPROVE`:
  - **Active** `addi-merge-on-approve` (`state` `active`) and the variable
    exactly `true`: do **not** `gh pr merge`. GHA merges as Addi.
  - **Explicitly disabled** (`disabled_manually`, `disabled_inactivity`, or
    `disabled_fork`): merge locally with `gh` as Addi on this approval
    callback, even when the variable is `true`. Do **not** re-enable the
    workflow, `workflow_dispatch` it, or send `repository_dispatch`.
  - Unknown workflow state is not disabled. A failed lookup, a missing
    workflow, an empty state, an unrecognized value, or `deleted` is
    unknown. If the variable is `true` or the variable lookup failed, stop
    and report. Do not local-merge.
- A local merge requires an `APPROVED` review whose `commit_id` equals the
  current `headRefOid`, required checks green on that head, and review
  threads triaged. No `--admin` and no other protection bypass.
  Stacked PRs use a merge commit.
- Do **not** treat chat "approved" as the proceed signal when a GitHub Approve
  path exists.
- Do **not** merge on Approve alone while unaddressed review comments remain.
- **Chat `notify_on_output` is best-effort.** Drain
  `AGENT_LOOP_WAKE_pr_approve` lines from the watcher terminal even when the
  chat stays quiet; treat user “I approved” / “check watchers” as a nudge to
  drain wakes immediately.
