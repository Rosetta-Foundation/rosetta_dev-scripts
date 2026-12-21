#!/usr/bin/env bash
# Local CI for this repository.
#
# Runs the same checks as .github/workflows/ci.yml. Hosted GitHub Actions
# remains the merge gate. This script does not post a commit status.
#
# Telemetry to the local actions-run list is best-effort. A
# missing or failing recorder does not change the exit
# code. Set ACTIONS_RUN_LIST_TELEMETRY=0 to skip telemetry.
#
# LOCAL_CI_CHECK_COMMAND and LOCAL_CI_RECORD_SH let tests prove that exit
# code without running the full suite.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# Bound each Jest pool. Never run independent CI steps out of order.
workers="${LOCAL_CI_WORKERS:-2}"
case "$workers" in
  1|2|3|4) ;;
  *) echo "LOCAL_CI_WORKERS must be an integer from 1 to 4" >&2; exit 2 ;;
esac

iso_now() {
  node -e 'process.stdout.write(new Date().toISOString())'
}

repo_name() {
  local url
  url="$(git remote get-url origin 2>/dev/null || true)"
  node -e '
    const url = process.argv[1] || "";
    const match = url.match(/[:/]([^/:]+)\/([^/]+?)(?:\.git)?$/);
    const name =
      match === null ? "local/rosetta_dev-scripts" : match[1] + "/" + match[2];
    process.stdout.write(name);
  ' "$url"
}

JOBS_FILE="$(mktemp "${TMPDIR:-/tmp}/local-ci-jobs.XXXXXX")"
trap 'rm -f "$JOBS_FILE"' EXIT

init_jobs() {
  node -e '
    const specs = process.argv.slice(1);
    const jobs = specs.map(spec => {
      const split = spec.indexOf("|");
      return {
        id: spec.slice(0, split),
        name: spec.slice(split + 1),
        status: "queued",
        conclusion: null
      };
    });
    process.stdout.write(JSON.stringify(jobs));
  ' "$@" >"$JOBS_FILE"
}

mark_job() {
  local id="$1" status="$2" conclusion="$3" dur="$4"
  JOB_ID="$id" JOB_STATUS="$status" JOB_CONCLUSION="$conclusion" \
    JOB_DURATION="$dur" JOBS_FILE="$JOBS_FILE" node -e '
      const fs = require("fs");
      const jobs = JSON.parse(fs.readFileSync(process.env.JOBS_FILE, "utf8"));
      const conclusion = process.env.JOB_CONCLUSION;
      const duration = process.env.JOB_DURATION;
      const status = process.env.JOB_STATUS;
      const now = new Date().toISOString();
      for (const job of jobs) {
        if (job.id !== process.env.JOB_ID) continue;
        job.status = status;
        job.conclusion =
          conclusion === "" || conclusion === "null" ? null : conclusion;
        if (status === "in_progress" && job.startedAt === undefined) {
          job.startedAt = now;
        }
        if (status === "completed") {
          job.finishedAt = now;
          if (duration !== "") job.durationSeconds = Number(duration);
        }
      }
      fs.writeFileSync(process.env.JOBS_FILE, JSON.stringify(jobs));
    '
}

emit_state() {
  if [[ "${ACTIONS_RUN_LIST_TELEMETRY:-1}" == "0" ]]; then
    return 0
  fi
  local status="$1" conclusion="$2" failed="${3:-}"
  local payload=""
  if ! payload="$(
    STATUS="$status" CONCLUSION="$conclusion" FAILED="$failed" \
      RUN_ID="$RUN_ID" REPO="$REPO" SHA="$SHA" ACTOR="$ACTOR" \
      STARTED="$STARTED_AT" RUN_GROUPS="$RUN_GROUPS" JOBS_FILE="$JOBS_FILE" \
      node -e '
        const fs = require("fs");
        const conclusion = process.env.CONCLUSION;
        const failed = process.env.FAILED;
        const payload = {
          runId: process.env.RUN_ID,
          repo: process.env.REPO,
          sha: process.env.SHA,
          kind: "local-ci",
          source: "laptop",
          status: process.env.STATUS,
          conclusion: conclusion.length === 0 ? null : conclusion,
          startedAt: process.env.STARTED,
          actor: process.env.ACTOR,
          groups: process.env.RUN_GROUPS.split(",").filter(Boolean),
          jobs: JSON.parse(fs.readFileSync(process.env.JOBS_FILE, "utf8"))
        };
        if (failed.length > 0) {
          payload.failedStep = failed;
          payload.currentStep = failed;
          payload.finishedAt = new Date().toISOString();
        } else if (process.env.STATUS === "completed") {
          payload.finishedAt = new Date().toISOString();
        }
        process.stdout.write(JSON.stringify(payload));
      '
  )"; then
    echo "local-ci: skip telemetry (could not build payload)" >&2
    return 0
  fi
  local recorder="${LOCAL_CI_RECORD_SH:-$ROOT/actions-run-list/scripts/record-run.sh}"
  bash "$recorder" "$payload" || true
  return 0
}

in_dir() {
  local dir="$1"
  shift
  (cd "$dir" && "$@")
}

run_check() {
  local id="$1"
  local name="$2"
  shift 2
  mark_job "$id" in_progress null ""
  emit_state in_progress "" ""
  local started=$SECONDS
  set +e
  "$@"
  local code=$?
  set -e
  local dur=$((SECONDS - started))
  if [[ "$code" -eq 0 ]]; then
    mark_job "$id" completed success "$dur"
    emit_state in_progress "" ""
    return 0
  fi
  mark_job "$id" completed failure "$dur"
  emit_state completed failure "$name"
  exit "$code"
}

RUN_ID="$(node -e 'process.stdout.write(require("crypto").randomUUID())')"
REPO="$(repo_name)"
SHA="$(git rev-parse HEAD)"
ACTOR="$(git config user.name 2>/dev/null || echo local)"
STARTED_AT="$(iso_now)"

if [[ -n "${LOCAL_CI_CHECK_COMMAND:-}" ]]; then
  RUN_GROUPS="local-ci"
  init_jobs "check|check"
  emit_state in_progress "" ""
  run_check check check bash -c "$LOCAL_CI_CHECK_COMMAND"
else
  RUN_GROUPS="team-setup,sdlc-workflow,actions-run-list"
  init_jobs \
    "install|install" \
    "team-setup-typecheck|team-setup typecheck" \
    "team-setup-test|team-setup test" \
    "sdlc-workflow-typecheck|sdlc-workflow typecheck" \
    "sdlc-workflow-test|sdlc-workflow test" \
    "actions-run-list-typecheck|actions-run-list typecheck" \
    "actions-run-list-test|actions-run-list test"
  emit_state in_progress "" ""
  run_check install install bun install --frozen-lockfile
  run_check team-setup-typecheck "team-setup typecheck" \
    in_dir team-setup bun run typecheck
  run_check team-setup-test "team-setup test" \
    in_dir team-setup bun run test:coverage --maxWorkers="$workers"
  run_check sdlc-workflow-typecheck "sdlc-workflow typecheck" \
    in_dir sdlc-workflow bun run typecheck
  run_check sdlc-workflow-test "sdlc-workflow test" \
    in_dir sdlc-workflow bun run test:coverage --maxWorkers="$workers"
  run_check actions-run-list-typecheck "actions-run-list typecheck" \
    in_dir actions-run-list bun run typecheck
  run_check actions-run-list-test "actions-run-list test" \
    in_dir actions-run-list bun run test:coverage --maxWorkers="$workers"
fi

emit_state completed success ""
echo "local-ci: green ${SHA}"
