Arm a background watcher for human GitHub Approve **or** Request changes on one or more PRs (`owner/repo#N`). On wake: read `signal` in the wake JSON — never merge on `changes_requested`; on `approved`, triage comments and apply `pr-approve-watch` merge authority.

Active `addi-merge-on-approve` (`state` `active`) and `ADDI_MERGE_ON_APPROVE=true`: do **not** `gh pr merge` — GHA merges as Addi. Explicitly disabled (`disabled_manually`, `disabled_inactivity`, `disabled_fork`): local `gh pr merge` as Addi on this approval. Require the approving review `commit_id` to equal the current `headRefOid`, required checks green on that head, and review threads triaged. No `--admin` bypass. Do not re-enable the workflow or dispatch it. Unknown workflow state is not disabled: do not local-merge when the variable is `true` or unknown.

Follow the `pr-approve-watch` skill (`.claude/skills/pr-approve-watch/SKILL.md` or `.cursor/skills/pr-approve-watch/SKILL.md`). Pass PR refs from the user or from PRs you just opened.

Note: chat wake notify is best-effort — drain `AGENT_LOOP_WAKE_pr_approve` from the watcher terminal if the chat stays quiet after a review.
