#!/usr/bin/env bash
set -euo pipefail

ORG="${ROSETTA_GITHUB_ORG:-Rosetta-Foundation}"
REPO="rosetta_dev-scripts"
DEST=""
install_tools=0
personal=0

die() { printf '%s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
origin_ok() {
  o="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  g="$(printf '%s' "${2:-$ORG}" | tr '[:upper:]' '[:lower:]')"
  r="$(printf '%s' "$REPO" | tr '[:upper:]' '[:lower:]')"
  case "$o" in
    "https://github.com/${g}/${r}.git"|"https://github.com/${g}/${r}"|\
    "git@github.com:${g}/${r}.git"|"git@github.com:${g}/${r}"|\
    "ssh://git@github.com/${g}/${r}.git"|"ssh://git@github.com/${g}/${r}") return 0 ;;
  esac
  return 1
}
ver_ok() {
  awk -v a="$1" -v r="$2" 'BEGIN {
    sub(/^v/, "", a)
    na = split(a, A, "."); nr = split(r, R, ".")
    for (i = 1; i <= nr; i++) {
      x = (i <= na ? A[i] + 0 : 0); y = R[i] + 0
      if (x > y) exit 0
      if (x < y) exit 1
    }
    exit 0
  }'
}
pyver() { python3 -c 'import sys; print("%d.%d.%d" % sys.version_info[:3])'; }

while [ $# -gt 0 ]; do
  case "$1" in
    --install-tools) install_tools=1 ;;
    --personal) personal=1 ;;
    --org) shift; [ $# -gt 0 ] || die "missing value for --org"; ORG="$1" ;;
    -*) die "unknown option: $1" ;;
    *) [ -z "$DEST" ] || die "unexpected argument: $1"; DEST="$1" ;;
  esac
  shift
done
DEST="${DEST:-$HOME/projects/rosetta}"
case "$ORG" in [A-Za-z0-9]*) ;; *) die "invalid org" ;; esac
case "$ORG" in *[!A-Za-z0-9._-]*) die "invalid org" ;; esac

if [ "$install_tools" -eq 1 ]; then
  [ "$(uname -s)" = Darwin ] || die "--install-tools requires macOS"
  have brew || die "Homebrew is required"
  PATH="$(brew --prefix)/bin:$(brew --prefix)/sbin:$PATH"
  have git || brew install git
  have gh || brew install gh
  if ! have python3 || ! ver_ok "$(pyver)" "3.9"; then brew install python; fi
  if ! have node || ! ver_ok "$(node --version)" "24.12"; then
    brew install node
  fi
  if ! have bun || ! ver_ok "$(bun --version)" "1.3"; then brew install oven-sh/bun/bun; fi
  if ! have agent && ! have claude && ! have codex; then brew install --cask codex; fi
  hash -r
fi

have git || die "git is required"
have gh || die "gh is required"
have python3 || die "python3 is required"
ver_ok "$(pyver)" "3.9" || die "python3 >= 3.9 is required"
have node || die "node is required"
ver_ok "$(node --version)" "24.12" || die "node >= 24.12 is required"
have bun || die "bun is required"
ver_ok "$(bun --version)" "1.3" || die "bun >= 1.3 is required"
gh auth status >/dev/null 2>&1 || gh auth login

mkdir -p "$DEST"
scripts="$DEST/$REPO"
[ ! -L "$scripts" ] || die "$REPO must not be a symlink"
if [ ! -e "$scripts/.git" ]; then
  [ ! -e "$scripts" ] || die "$REPO exists and is not a git checkout"
  printf 'cloning %s\n' "$REPO"
  gh repo clone "$ORG/$REPO" "$scripts" || die "failed to clone $REPO"
fi
origin="$(git -C "$scripts" config --get remote.origin.url || true)"
origin_ok "$origin" || die "$REPO origin is not the expected GitHub remote"
printf 'bun install in %s\n' "$scripts"
(cd "$scripts" && bun install --frozen-lockfile) || die "bun install failed in $scripts"

py=""
src="${BASH_SOURCE[0]:-}"
if [ -n "$src" ] && [ -f "$src" ]; then
  here="$(cd "$(dirname "$src")" && pwd)"
  if [ -e "$here/.git" ] && [ -f "$here/team-setup/scripts/bootstrap_workspace.py" ]; then
    here_origin="$(git -C "$here" config --get remote.origin.url 2>/dev/null || true)"
    if origin_ok "$here_origin" || origin_ok "$here_origin" "Rosetta-Foundation"; then
      py="$here/team-setup/scripts/bootstrap_workspace.py"
    fi
  fi
fi
[ -n "$py" ] || py="$scripts/team-setup/scripts/bootstrap_workspace.py"
[ -f "$py" ] || die "bootstrap_workspace.py not found"
if [ "$personal" -eq 1 ]; then python3 "$py" "$DEST" --personal; else python3 "$py" "$DEST"; fi
