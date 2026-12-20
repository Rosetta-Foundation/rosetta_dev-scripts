#!/bin/bash
# Explicit installation only. Never invoke this from team setup automatically.
set -euo pipefail
umask 077
root="$HOME/.local/share/rosetta/idle-approval"
label=org.rosetta.idle-approval
agent="$HOME/Library/LaunchAgents/$label.plist"
domain="gui/$(id -u)"
if [[ $# != 2 || ! "$2" =~ ^[A-Za-z0-9-]+$ ]]; then
  echo 'usage: install-idle-approval.sh /absolute/workspace github-reviewer' >&2
  exit 2
fi
[[ "$1" == /* && -d "$1/rosetta_dev-scripts" && -x /opt/homebrew/bin/gh ]]
[[ -x "$HOME/.config/rosetta/github-app-activate-openssl.sh" ]]
mkdir -p "$root" "$HOME/Library/LaunchAgents"
chmod 700 "$root"
install -m 600 "$(dirname "$0")/idle_approval.py" "$root/idle_approval.py.new"
mv "$root/idle_approval.py.new" "$root/idle_approval.py"
/usr/bin/python3 -I - "$root" "$agent" "$label" "$1" "$2" <<'PY'
import json, plistlib, sys, time
from pathlib import Path
root, plist, label, workspace, reviewer = sys.argv[1:]
base = Path(root)
config = base / 'config.json'
settings = dict(workspace=str(Path(workspace).resolve()), reviewer=reviewer)
if config.exists():
    old = json.loads(config.read_text())
    if any(old[k] != v for k, v in settings.items()):
        raise SystemExit('Installation scope differs from the saved scope.')
else:
    config.write_text(json.dumps(dict(settings, since=time.time())))
with open(plist, "wb") as out:
    plistlib.dump(dict(Label=label, RunAtLoad=True, StartInterval=30, Umask=63,
                      ProgramArguments=['/usr/bin/python3','-I',str(base/'idle_approval.py'),'--apply'],
                      StandardOutPath=str(base/'activity.log'),
                      StandardErrorPath=str(base/'errors.log')), out)
PY
plutil -lint "$agent"
if launchctl print "$domain/$label" >/dev/null 2>&1; then
  launchctl bootout "$domain/$label"
fi
launchctl bootstrap "$domain" "$agent"
