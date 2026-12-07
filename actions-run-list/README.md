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
origin and replaces `<main>` when a POST or a CloudFormation tick
publishes a snapshot.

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
without changing their exit code. Other emitters can POST directly:

```bash
bash actions-run-list/scripts/record-run.sh '{"runId":"…","kind":"local-ci"}'
```

If the server is down or the token file is absent, `record-run.sh`
prints one skip line and exits 0. It does not create a token. Set
`ACTIONS_RUN_LIST_TELEMETRY=0` to skip telemetry from `local-ci.sh`.

`ACTIONS_RUN_LIST_URL` overrides the POST URL. `ACTIONS_RUN_LIST_TOKEN`
or `ACTIONS_RUN_LIST_TOKEN_FILE` overrides the credential lookup.

## Checks

Hosted CI (`.github/workflows/ci.yml`) typechecks and coverage-tests
this package along with `team-setup` and `sdlc-workflow`. Local CI runs
those same commands. A red check still exits non-zero when telemetry
fails.

The AWS Function URL entry (`lambda.ts`) stays HTTP-only. Swapping
`IRunRepository` for another store later is a binding change, not a
change to this boundary.
