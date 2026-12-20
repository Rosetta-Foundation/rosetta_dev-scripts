"""Handle new, watched Foundation approvals independently of a chat process."""
import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import time

HOME = Path.home()
ROOT = Path(__file__).resolve().parent
INBOX = HOME / ".rosetta/wake"
ORG = "Rosetta-Foundation"
BOT = "rosetta-s-addi-m"
REPOS = {"rosetta_" + s for s in ("cli", "chronicle", "dev-scripts", "docs", "wayfinder")}
DISABLED = {"disabled_manually", "disabled_inactivity", "disabled_fork"}
QUERY = """
query($name:String!, $n:Int!) {
  viewer { login }
  repository(owner:"Rosetta-Foundation",name:$name) {
    pullRequest(number:$n) {
      state author {login __typename} isDraft isCrossRepository baseRefName
      headRefOid mergeStateStatus reviewDecision mergeable
      comments {totalCount}
      latestReviews(first:100) {pageInfo{hasNextPage} nodes{
        author{login __typename} state commit{oid} submittedAt
      }}
      reviews(first:100) {pageInfo{hasNextPage} nodes{body state}}
      reviewThreads(first:100) {pageInfo{hasNextPage} nodes{isResolved}}
      commits(last:1) {nodes{commit{oid statusCheckRollup{
        state contexts(first:100){pageInfo{hasNextPage} nodes{
          ... on CheckRun {name status conclusion}
          ... on StatusContext {context state}
        }}
      }}}}
    }
  }
}
"""


def run(args, env=None, cwd=ROOT):
    return subprocess.run(args, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                          capture_output=True, text=True, timeout=65, check=True).stdout


def app():
    # Only the operator-installed activation helper can supply a token.
    script = HOME / ".config/rosetta/github-app-activate-openssl.sh"
    env = dict(HOME=str(HOME), PATH="/opt/homebrew/bin:/usr/bin:/bin",
               GH_PROMPT_DISABLED="1", GH_HOST="github.com")
    token = run(["/bin/bash", "-ec", 'exports=$(bash "$1"); eval "$exports"; printf %s "${GH_TOKEN:?}"',
                 "activate", str(script)], env)
    env["GH_TOKEN"] = token

    def gh(*args):
        return run(["/opt/homebrew/bin/gh", *args], env)
    return gh


def pages(group):
    if group["pageInfo"]["hasNextPage"]:
        raise ValueError("incomplete result")
    return group["nodes"]


def gate(p, reviewer, required):
    if p["state"] != "OPEN":
        return p["state"]
    if (p["author"] != {"__typename": "Bot", "login": BOT} or p["isDraft"]
            or p["isCrossRepository"] or p["baseRefName"] != "main"):
        return "outside-scope"
    sha = p["headRefOid"]
    latest = pages(p["latestReviews"])
    if (p["reviewDecision"] != "APPROVED" or
            any(r["state"] == "CHANGES_REQUESTED" for r in latest) or
            not any(r["author"] == {"__typename": "User", "login": reviewer}
                    and r["state"] == "APPROVED" and (r["commit"] or {}).get("oid") == sha
                    for r in latest)):
        return "needs-current-approval"
    if (p["comments"]["totalCount"] or any(r["body"].strip() for r in pages(p["reviews"]))
            or any(not t["isResolved"] for t in pages(p["reviewThreads"]))):
        return "needs-triage"
    if p["mergeable"] != "MERGEABLE" or p["mergeStateStatus"] != "CLEAN":
        return "waiting-for-clean"
    commit = p["commits"]["nodes"][0]["commit"]
    rollup = commit["statusCheckRollup"]
    if commit["oid"] != sha or not rollup or rollup["state"] != "SUCCESS":
        return "waiting-for-checks"
    names = set()
    for check in pages(rollup["contexts"]):
        if "name" in check:
            if check["status"] != "COMPLETED" or check["conclusion"] != "SUCCESS":
                return "waiting-for-checks"
            names.add(check["name"])
        elif check["state"] == "SUCCESS":
            names.add(check["context"])
        else:
            return "waiting-for-checks"
    return "ready" if names and required <= names else "waiting-for-checks"


def authority(api, repo):
    workflows = api(repo + "/actions/workflows?per_page=100")
    if workflows["total_count"] != len(workflows["workflows"]):
        raise ValueError("incomplete workflows")
    state = next((w["state"] for w in workflows["workflows"]
                  if w["path"] == ".github/workflows/addi-merge-on-approve.yml"), None)
    if state in DISABLED:
        return "local"
    for prefix in (repo, "orgs/" + ORG):
        page = api(prefix + "/actions/variables?per_page=100")
        if page["total_count"] != len(page["variables"]):
            raise ValueError("incomplete variables")
        for var in page["variables"]:
            if var["name"] == "ADDI_MERGE_ON_APPROVE":
                if var["value"] != "true":
                    return "local"
                return "actions" if state == "active" else "unknown-authority"
    return "local"  # both complete lists confirmed absence


def process(gh, name, number, reviewer, apply):
    repo = ORG + "/" + name
    path = "repos/" + repo

    def api(endpoint):
        return json.loads(gh("api", endpoint))

    def inspect():
        data = json.loads(gh("api", "graphql", "-f", "query=" + QUERY,
                             "-f", "name=" + name, "-F", "n=" + str(number)))
        if data.get("errors") or data["data"]["viewer"]["login"] != BOT + "[bot]":
            raise PermissionError("identity or read failed")
        return data["data"]["repository"]["pullRequest"]

    p = inspect()
    result = gate(p, reviewer, set())
    if result != "ready":
        return result
    owner = authority(api, path)
    if owner != "local":
        return owner
    protection = api(path + "/branches/main")["protection"]
    required = set(protection["required_status_checks"]["contexts"])
    rules = api(path + "/rules/branches/main?per_page=100")
    if len(rules) >= 100:
        raise ValueError("incomplete rules")
    for rule in rules:
        if rule["type"] == "required_status_checks":
            required.update(x["context"] for x in rule["parameters"]["required_status_checks"])
    current = inspect()
    result = gate(current, reviewer, required)
    if result != "ready" or not apply:
        return result
    if current["headRefOid"] != p["headRefOid"]:
        return "head-changed"
    gh("pr", "merge", str(number), "-R", repo, "--merge", "--match-head-commit", p["headRefOid"])
    return "MERGED" if inspect()["state"] == "MERGED" else "awaiting-confirmation"


def target(event, since):
    data = event.get("data") or {}
    name = data.get("repo", "").removeprefix(ORG + "/")
    n = data.get("number")
    if name not in REPOS or type(n) is not int or n <= 0:
        return None
    key = f"{ORG}/{name}#{n}"
    if (event.get("kind") != "pr_approve" or data.get("signal") != "approved"
            or data.get("repo") != ORG + "/" + name or data.get("target") != key
            or event.get("dedupeKey") != key + "-approved"):
        return None
    created = dt.datetime.fromisoformat(event["createdAt"].replace("Z", "+00:00"))
    if not created.tzinfo or not since <= created.timestamp() <= time.time():
        return None
    return name, n


def sync(workspace, name):
    folder = Path(workspace) / name
    def git(*args):
        return run(["/usr/bin/git", "-c", "core.hooksPath=/dev/null", *args], cwd=folder).strip()
    if (folder.resolve() != folder or
            git("remote", "get-url", "origin") != f"git@github.com:{ORG}/{name}.git" or
            git("branch", "--show-current") != "main" or git("status", "--porcelain")):
        return "checkout-left-alone"
    git("pull", "--ff-only", "origin", "main")
    return "synced"


def save(path, obj):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(obj, sort_keys=True) + "\n")
    temp.replace(path)


def tick(config, apply, inbox=INBOX, root=ROOT, connect=app):
    now = time.time()
    gh = None
    for folder in ("pending", "consumed"):
        for file in (inbox / folder).glob("pr_approve-Rosetta-Foundation-*-approved.json"):
            if file.is_symlink() or not file.is_file() or file.stat().st_mtime < config["since"]:
                continue
            try:
                event = json.loads(file.read_bytes())
                pair = target(event, config["since"])
            except (ValueError, TypeError, AttributeError, OSError, KeyError):
                continue
            if not pair:
                continue
            name, n = pair
            receipt = root / f"{name}-{n}.json"
            prior = json.loads(receipt.read_text()) if receipt.exists() else {}
            fresh = prior.get("event") != event["createdAt"]
            if not fresh and (prior["done"] or prior["retry"] > now):
                continue
            if (root / "PAUSE").exists():
                return
            try:
                gh = gh or connect()
                status = process(gh, name, n, config["reviewer"], apply)
            except Exception as exc:
                status = "retry-" + type(exc).__name__
            if not apply:
                print(name, n, status)
                continue
            done = status in ("MERGED", "CLOSED", "outside-scope")
            out = dict(event=event["createdAt"], checked=now, status=status, done=done,
                       retry=now + (300 if status in ("needs-triage", "needs-current-approval",
                                                      "outside-scope", "actions") else 30))
            if status == "MERGED":
                try:
                    out["sync"] = sync(config["workspace"], name)
                except Exception:
                    out["sync"] = "sync-failed"
            save(receipt, out)
            if status in ("MERGED", "CLOSED") and folder == "pending":
                dest = inbox / "consumed" / file.name
                dest.parent.mkdir(exist_ok=True)
                if file.exists() and not dest.exists() and json.loads(file.read_bytes()) == event:
                    file.rename(dest)
            if fresh or prior.get("status") != status:
                message = f"{name} #{n} {status}"
                print(message, flush=True)
                subprocess.run(["/usr/bin/osascript", "-e",
                                f'display notification "{message}" with title "Rosetta PR"'],
                               timeout=8, check=False)


if __name__ == "__main__":
    import sys
    os.umask(0o077)
    if sys.argv[1:] not in (["--apply"], ["--check"]):
        raise SystemExit("specify --check or --apply")
    with (ROOT / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        tick(json.loads((ROOT / "config.json").read_text()), sys.argv[1] == "--apply")
