#!/usr/bin/env bash
# Best-effort POST of one run JSON payload to this workspace's loopback
# run list. Missing token or server: one skip line and exit 0. Never
# changes the caller's success, and never prints the token.
set -u

PKG="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_URL="${ACTIONS_RUN_LIST_URL:-}"
ENV_TOKEN="${ACTIONS_RUN_LIST_TOKEN:-}"
ENV_TOKEN_FILE="${ACTIONS_RUN_LIST_TOKEN_FILE:-}"
URL="$ENV_URL"
TOKEN="$ENV_TOKEN"
TOKEN_FILE="$ENV_TOKEN_FILE"

need_resolve=false
if [[ -z "$URL" ]]; then
  need_resolve=true
fi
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

PAYLOAD="${1:-}"
if [[ -z "$PAYLOAD" ]]; then
  echo "record-run: skip (empty payload)" >&2
  exit 0
fi

if ! curl -sS --noproxy '*' -m 2 -X POST "$URL" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD" >/dev/null; then
  echo "record-run: skip (server down at $URL)" >&2
fi
exit 0
