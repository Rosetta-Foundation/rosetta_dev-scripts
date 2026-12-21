#!/usr/bin/env bash
# Best-effort local recording. An explicit URL selects the HTTP client.
# The writer and server resolve the same workspace from the package directory.
set -u

PKG="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_URL="${ACTIONS_RUN_LIST_URL:-}"
ENV_TOKEN="${ACTIONS_RUN_LIST_TOKEN:-}"
ENV_TOKEN_FILE="${ACTIONS_RUN_LIST_TOKEN_FILE:-}"
URL="$ENV_URL"
TOKEN="$ENV_TOKEN"
TOKEN_FILE="$ENV_TOKEN_FILE"

PAYLOAD="${1:-}"
if [[ -z "$PAYLOAD" ]]; then
  echo "record-run: skip (empty payload)" >&2
  exit 0
fi

if [[ -z "$ENV_URL" ]]; then
  if ! (cd "$PKG" && printf '%s' "$PAYLOAD" | ./node_modules/.bin/tsx src/cli.ts - >/dev/null 2>&1); then
    echo "record-run: skip (local writer unavailable or write failed)" >&2
  fi
  exit 0
fi

need_resolve=false
if [[ -z "$TOKEN" && -z "$TOKEN_FILE" ]]; then
  need_resolve=true
fi

if [[ "$need_resolve" == true ]]; then
  if resolved="$(cd "$PKG" && bunx tsx src/print-client-env.ts 2>/dev/null)"; then
    # shellcheck disable=SC2163
    eval "$resolved"
  fi
fi

if [[ -n "$ENV_URL" ]]; then
  URL="$ENV_URL"
fi
if [[ -n "$ENV_TOKEN" ]]; then
  TOKEN="$ENV_TOKEN"
fi
if [[ -n "$ENV_TOKEN_FILE" ]]; then
  TOKEN_FILE="$ENV_TOKEN_FILE"
fi

if [[ -z "$URL" ]]; then
  echo "record-run: skip (no loopback URL)" >&2
  exit 0
fi

if [[ -z "$TOKEN" ]]; then
  if [[ -z "${TOKEN_FILE:-}" || ! -s "$TOKEN_FILE" ]]; then
    echo "record-run: skip (no token)" >&2
    exit 0
  fi
  TOKEN="$(tr -d '[:space:]' <"$TOKEN_FILE")"
fi

# Keep credentials out of process arguments and diagnostics.
umask 077
cfg=$(mktemp) || exit 0
trap 'rm -f "$cfg"' EXIT
if [[ "$TOKEN" == *$'\n'* || "$TOKEN" == *$'\r'* ]]; then
  echo 'record-run: skip (invalid token)' >&2
  exit 0
fi
printf 'Authorization: Bearer %s\n' "$TOKEN" >"$cfg"
if ! curl -fsS --noproxy '*' -m 2 -X POST "$URL" \
  -H "@$cfg" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD" >/dev/null; then
  echo "record-run: skip (server down or rejected update)" >&2
fi
exit 0
