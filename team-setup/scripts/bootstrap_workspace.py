#!/usr/bin/env python3
from __future__ import annotations

import json, os, re, shutil, subprocess, sys, tempfile
from pathlib import Path

SAFE = re.compile(r"^(?!-)(?!\.\.?$)[A-Za-z0-9._-]+$")
LAUNCH = ("rosetta", "rolling_chat.py", "rolling_window.py", "codex_usage.py", "READY-ROOM-RESUME.md")


def die(msg):
    print(msg, file=sys.stderr)
    raise SystemExit(1)


def run(cmd, cwd=None):
    proc = subprocess.run(cmd, cwd=cwd, text=True, capture_output=True)
    if proc.returncode:
        msg = "failed: " + " ".join(cmd)
        if cwd:
            msg += " (cwd: " + cwd + ")"
        die(msg)
    return proc.stdout


def tok(val, label):
    if not isinstance(val, str) or not SAFE.fullmatch(val):
        die("unsafe " + label)
    return val


def origin_ok(url, org, repo):
    u = url.strip()
    if u.lower().endswith(".git"):
        u = u[:-4]
    u = u.lower()
    org = org.lower()
    repo = repo.lower()
    return u in (
        "https://github.com/%s/%s" % (org, repo),
        "git@github.com:%s/%s" % (org, repo),
        "ssh://git@github.com/%s/%s" % (org, repo),
    )


def escape_ok(root, path):
    root_r = root.resolve()
    probe = path
    while not probe.exists() and not probe.is_symlink():
        if probe.parent == probe:
            break
        probe = probe.parent
    resolved = probe.resolve()
    if resolved != root_r and root_r not in resolved.parents:
        die("symlink escape")


def ensure_repo(dest, name, org, repo):
    path = dest / name
    if path.is_symlink():
        die("symlink repo rejected: " + name)
    if path.exists():
        if not path.is_dir():
            die("not a directory: " + name)
        if not origin_ok(run(["git", "-C", str(path), "remote", "get-url", "origin"]), org, repo):
            die("origin mismatch: " + name)
        return path
    print("cloning " + name)
    run(["gh", "repo", "clone", "%s/%s" % (org, repo), str(path)])
    if path.is_symlink() or not path.is_dir():
        die("clone failed: " + name)
    if not origin_ok(run(["git", "-C", str(path), "remote", "get-url", "origin"]), org, repo):
        die("origin mismatch: " + name)
    return path


def bun_frozen(path):
    if (path / "bun.lock").is_file():
        print("bun install in " + str(path))
        run(["bun", "install", "--frozen-lockfile"], cwd=str(path))


def personal_repo():
    login = tok(run(["gh", "api", "user", "--jq", ".login"]).strip(), "login")
    name = tok("rosetta_chronicle_" + login.lower(), "personal repo")
    priv = run(["gh", "repo", "view", "%s/%s" % (login, name), "--json", "isPrivate", "--jq", ".isPrivate"]).strip()
    if priv != "true":
        die("personal chronicle must exist and be private")
    return login, name


def personalish(part):
    return part.startswith("rosetta_chronicle_")


def rel_folder(folder, stage):
    item = dict(folder)
    path = item.get("path") or ""
    if path:
        p = Path(path)
        if p.is_absolute():
            try:
                item["path"] = p.resolve().relative_to(stage.resolve()).as_posix()
            except ValueError:
                item["path"] = path
    return item


def wanted_folders(folders, stage, dest, personal):
    out, seen = [], set()
    for folder in folders:
        item = rel_folder(folder, stage)
        path = item.get("path")
        if not path or path in seen:
            continue
        name = Path(path).name
        if personalish(name) and (personal is None or name != personal or not (dest / path).is_dir()):
            continue
        out.append(item)
        seen.add(path)
    if "rosetta_cli" not in seen:
        out.append({"path": "rosetta_cli"})
    return out


def atomic_write(path, text):
    fd, tmp = tempfile.mkstemp(prefix="." + path.name + ".", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
        os.replace(tmp, str(path))
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def write_workspace(stage_ws, dest_ws, stage, dest, personal):
    escape_ok(dest, dest_ws)
    incoming = json.loads(stage_ws.read_text(encoding="utf-8"))
    incoming["folders"] = wanted_folders(incoming.get("folders") or [], stage, dest, personal)
    if dest_ws.is_symlink() or (dest_ws.exists() and not dest_ws.is_file()):
        die("workspace path conflict")
    if not dest_ws.exists():
        atomic_write(dest_ws, json.dumps(incoming, indent=2, ensure_ascii=False) + "\n")
        return
    current = json.loads(dest_ws.read_text(encoding="utf-8"))
    folders = list(current.get("folders") or [])
    have = set(f.get("path") for f in folders)
    changed = False
    for folder in incoming["folders"]:
        if folder.get("path") not in have:
            folders.append(folder)
            have.add(folder.get("path"))
            changed = True
    if "rosetta_cli" not in have:
        folders.append({"path": "rosetta_cli"})
        changed = True
    if not changed:
        return
    current["folders"] = folders
    atomic_write(dest_ws, json.dumps(current, indent=2, ensure_ascii=False) + "\n")


def stage_files(stage):
    return [src for src in stage.rglob("*") if src.is_file()]


def install_stage(stage, dest, personal):
    for src in stage_files(stage):
        rel = src.relative_to(stage)
        if personal is None and any(personalish(p) for p in rel.parts):
            continue
        target = dest / rel
        escape_ok(dest, target)
        if rel.name == "all.code-workspace":
            write_workspace(src, target, stage, dest, personal)
            continue
        if target.exists() or target.is_symlink():
            same = target.is_file() and not target.is_symlink() and target.read_bytes() == src.read_bytes()
            if not same:
                print("differs, kept existing: " + rel.as_posix())
            continue
        escape_ok(dest, target.parent)
        target.parent.mkdir(parents=True, exist_ok=True)
        escape_ok(dest, target)
        shutil.copy2(src, target)


def put_launcher(src, target, dest):
    if not src.is_file():
        die("missing launcher source: " + src.name)
    escape_ok(dest, target)
    if target.exists() or target.is_symlink():
        if target.is_symlink() or not target.is_file() or target.read_bytes() != src.read_bytes():
            die("launcher conflict: " + target.name)
        return
    shutil.copy2(src, target)


def main():
    argv = sys.argv[1:]
    personal = False
    if argv[-1:] == ["--personal"]:
        personal = True
        argv = argv[:-1]
    if len(argv) != 1 or argv[0].startswith("-"):
        die("usage: bootstrap_workspace.py DEST [--personal]")
    dest = Path(argv[0]).expanduser().resolve()
    if not dest.is_dir():
        die("DEST must be an existing directory")
    if (dest / "rosetta_dev-scripts").is_symlink():
        die("symlink repo rejected: rosetta_dev-scripts")
    team = dest / "rosetta_dev-scripts" / "team-setup"
    shared_file = team / "src" / "config" / "shared.json"
    if not shared_file.is_file():
        die("missing team-setup shared.json")
    shared = json.loads(shared_file.read_text(encoding="utf-8"))
    tok(shared["org"], "org")
    repos, names = [], set()
    for entry in shared.get("flatRepos") or []:
        name = tok(entry["name"], "name")
        org = tok(entry.get("org", shared["org"]), "org")
        repo = tok(entry.get("ghRepo", name), "ghRepo")
        repos.append((name, org, repo))
        names.add(name)
    if "rosetta_cli" not in names:
        repos.append(("rosetta_cli", "Rosetta-Foundation", "rosetta_cli"))
    for name, org, repo in repos:
        ensure_repo(dest, name, org, repo)
    personal_name = None
    if personal:
        login, personal_name = personal_repo()
        ensure_repo(dest, personal_name, login, personal_name)
    for name, _, _ in repos:
        if name != "rosetta_dev-scripts":
            bun_frozen(dest / name)
    cli = dest / "rosetta_cli"
    proto = cli / "prototype"
    if proto.is_symlink():
        die("symlink rejected: rosetta_cli/prototype")
    if not proto.is_dir():
        die("missing rosetta_cli/prototype")
    bridge = proto / "bridge"
    if bridge.is_symlink():
        die("symlink rejected: rosetta_cli/prototype/bridge")
    if not bridge.is_dir():
        die("missing rosetta_cli/prototype/bridge")
    bun_frozen(bridge)
    print("building rosetta_cli")
    run(["bun", "run", "build"], cwd=str(cli))
    print("building bridge")
    run(["bun", "run", "build"], cwd=str(bridge))
    if not (bridge / "dist" / "index.js").is_file():
        die("missing bridge/dist/index.js")
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        print("updating workspace config")
        run(["bun", "run", "dev", "--", "update-config", "--base-dir", str(stage)], cwd=str(team))
        skill_src = dest / "rosetta_docs" / "process" / "source-digest" / "SKILL.md"
        if skill_src.is_file() and not skill_src.is_symlink():
            skill_dst = stage / ".cursor" / "skills" / "source-digest" / "SKILL.md"
            if not skill_dst.exists() and not skill_dst.is_symlink():
                skill_dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(skill_src, skill_dst)
        for req in ("AGENTS.md", "CLAUDE.md", "all.code-workspace"):
            if not (stage / req).is_file():
                die("missing generated " + req)
        install_stage(stage, dest, personal_name)
        for req in ("AGENTS.md", "CLAUDE.md", "all.code-workspace"):
            got = dest / req
            if got.is_symlink() or not got.is_file():
                die("missing generated " + req)
    for name in LAUNCH:
        put_launcher(proto / name, dest / name, dest)
    os.chmod(dest / "rosetta", 0o755)
    for src in sorted(proto.glob("test_*.py")):
        put_launcher(src, dest / src.name, dest)
    link = dest / "bridge"
    escape_ok(dest, link)
    want = "rosetta_cli/prototype/bridge"
    if link.exists() or link.is_symlink():
        if not link.is_symlink() or os.readlink(link) != want:
            die("launcher conflict: bridge")
    else:
        os.symlink(want, link)
    run(["./rosetta", "hosts"], cwd=str(dest))
    print("bootstrap complete")


if __name__ == "__main__":
    main()
