#!/usr/bin/env bash
# Run the Foundation tooling suites in two fresh checkouts. Only counts go to stdout.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
base_ref=${1:?supply the integration revision}
head=$(git rev-parse --verify --end-of-options "${2:-HEAD}^{commit}")
target=$(git rev-parse --verify --end-of-options "$base_ref^{commit}")
base=$(git merge-base "$target" "$head")
root=$PWD
scratch=$(mktemp -d)
scratch=$(cd "$scratch" && pwd -P)
cleanup() {
  cd "$root"
  for group in head base; do
    if [[ -f "$scratch/$group/.git" ]]; then
      git worktree remove --force "$scratch/$group"
    fi
  done
  rmdir "$scratch"
}
trap cleanup EXIT
export HUSKY=0
measure() (
  git worktree add --quiet --detach "$scratch/$1" "$2"
  cd "$scratch/$1"
  bun install --frozen-lockfile
  for package in team-setup sdlc-workflow actions-run-list team-setup/addi-merge-webhook; do
    (
      cd "$package"
      if [[ "$package" == team-setup/addi-merge-webhook ]]; then
        bun install --frozen-lockfile
      fi
      bun run test:coverage --runInBand --coverageReporters=json
    )
  done
)
measure base "$base" >&2
measure head "$head" >&2
cd "$scratch/head/sdlc-workflow"
node_modules/.bin/tsx src/index.ts coverage --repo "$scratch/head" --baseline "$scratch/base" --base "$base" --head "$head"
