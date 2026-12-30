# actions-run-list

Loopback run list for local CI and deploy progress. One package, one
process per workspace instance. Port, data directory, and token are
configured separately so two checkouts on the same machine do not share
runs.

The page groups runs by repository. Check-group labels on a run are
only an ETA hint. This list does not read or write GitHub Projects, and
it does not replace hosted GitHub Actions.

```bash
# from the rosetta_dev-scripts repo root
bun run --filter actions-run-list start
```

The process prints `listening on http://127.0.0.1:<port>/` (or
`http://[::1]:<port>/`). Open that URL. The page uses `/ws` on the same
origin and replaces `<main>` on local commits, authenticated HTTP writes and CloudFormation updates.

`startedAt` stays UTC ISO-8601 in the store and in `<time datetime>`.
The page formats that instant in the operator's local 12-hour time.

## Instance boundary

Defaults are derived from the workspace directory (the nearest parent
that contains `rosetta_dev-scripts` or `all.code-workspace`). The
directory path is hashed. It is not written to the store, the HTML, or
the listen log.

| Variable | Default |
| --- | --- |
| `ACTIONS_RUN_LIST_INSTANCE` | first 16 hex chars of the workspace hash |
| `ACTIONS_RUN_LIST_PORT` | stable port in 20000–39999 from the instance id |
| `ACTIONS_RUNS_DIR` | `~/.local/share/rosetta/actions-runs/<instance-id>/` |
| `ACTIONS_RUN_LIST_TOKEN` | file `token` inside the data directory, mode `0600` |
| `ACTIONS_RUN_LIST_BIND` | `127.0.0.1` (`localhost` and `::1` are the only other values accepted) |

The default data directory is mode `0700`. Set `ACTIONS_RUNS_DIR` only
when that directory is private to one instance. An explicit instance id
must match `^[a-z0-9][a-z0-9-]{0,62}$`.

POST `/runs` requires the instance token (`Authorization: Bearer …` or
`X-Actions-Run-Token`). A run id owned by another instance is left in
place and the write is refused. GET `/` and GET `/runs` return only
this instance.

## Recording a run

`scripts/local-ci.sh` runs this repo's hosted checks and emits telemetry
without changing their exit code. Other emitters can use the same writer.

```bash
bash actions-run-list/scripts/record-run.sh '{"runId":"…","kind":"local-ci"}'
```

With Node 22.13+ and dependencies installed, the script writes to
`runs.sqlite` in this instance’s data directory. It works without a
server or token. The first open imports valid rows from `runs.jsonl`
once. The source file remains intact. Each writer locks before reading
and merging a run. The server checks for external commits every second.
A missing writer or rejected write prints a diagnostic and leaves CI
unchanged. For a strict exit code, pipe JSON to
`bun run --filter actions-run-list record -- -` from the repo root.

Set `ACTIONS_RUN_LIST_URL` to use authenticated HTTP instead. In that
mode `ACTIONS_RUN_LIST_TOKEN` or `ACTIONS_RUN_LIST_TOKEN_FILE` overrides
credential lookup. An unavailable listener can miss those updates.
`ACTIONS_RUN_LIST_TELEMETRY=0` skips recording from `local-ci.sh`.

## Checks

Hosted CI (`.github/workflows/ci.yml`) typechecks and coverage-tests
this package along with `team-setup` and `sdlc-workflow`. Local CI runs
those same commands. A red check still exits non-zero when telemetry
fails.

The AWS Function URL entry (`lambda.ts`) stays HTTP-only. Swapping
`IRunRepository` for another store later is a binding change, not a
change to this boundary.

### Dashboard appearance

System follows device changes. Choose Light or Dark to save an override in this browser for the dashboard origin. System clears it. Incoming runs update the list without resetting the selector.

Edit browser behavior in `browser/dashboard.ts`. Run `bun run build:dashboard` to regenerate `src/utils/dashboard.generated.ts` and include it in the change. The build tool `scripts/embed-dashboard.mjs` packages strict TypeScript output into the self-contained HTML report. Typecheck and build verify the generated module.
