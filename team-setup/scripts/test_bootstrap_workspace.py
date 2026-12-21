#!/usr/bin/env python3
import json, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bootstrap_workspace as ws

LAUNCH = ("rosetta", "rolling_chat.py", "rolling_window.py", "codex_usage.py", "READY-ROOM-RESUME.md")


class BootstrapTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.dest = self.base / "dest"
        self.dest.mkdir()
        cfg = self.dest / "rosetta_dev-scripts" / "team-setup" / "src" / "config"
        cfg.mkdir(parents=True)
        (cfg / "shared.json").write_text(json.dumps({
            "org": "Example",
            "flatRepos": [
                {"name": "rosetta_dev-scripts"},
                {"name": "rosetta_docs", "org": "Rosetta-Foundation"},
            ],
        }))
        self.private, self.bad_origin, self.clones = "true", {}, []

    def tearDown(self):
        self.tmp.cleanup()

    def fake_run(self, cmd, cwd=None, **kwargs):
        cmd = list(cmd)
        if cmd[:3] == ["gh", "repo", "clone"]:
            self.clones.append(cmd[3])
            path = Path(cmd[4]); path.mkdir(parents=True, exist_ok=True)
            if path.name == "rosetta_cli":
                proto = path / "prototype"; (proto / "bridge").mkdir(parents=True)
                for name in LAUNCH:
                    (proto / name).write_text(name)
            return ""
        if cmd[:2] == ["git", "-C"] and cmd[3:] == ["remote", "get-url", "origin"]:
            name = Path(cmd[2]).name
            if name in self.bad_origin:
                return self.bad_origin[name]
            if name.startswith("rosetta_chronicle_"):
                org = "alice"
            elif name == "rosetta_dev-scripts":
                org = "Example"
            else:
                org = "Rosetta-Foundation"
            return "https://github.com/%s/%s.git\n" % (org, name)
        if cmd[:3] == ["bun", "run", "build"] and cwd and str(cwd).endswith("bridge"):
            dist = Path(cwd) / "dist"; dist.mkdir(exist_ok=True)
            (dist / "index.js").write_text("built")
            return ""
        if "update-config" in cmd:
            stage = Path(cmd[cmd.index("--base-dir") + 1])
            (stage / "all.code-workspace").write_text(json.dumps({"folders": [
                {"path": "rosetta_docs"}, {"path": "rosetta_chronicle_generated"}]}))
            (stage / "notes.txt").write_text("generated")
            (stage / "AGENTS.md").write_text("agents")
            (stage / "CLAUDE.md").write_text("claude")
            return ""
        if cmd[:4] == ["gh", "api", "user", "--jq"]:
            return "alice\n"
        if cmd[:3] == ["gh", "repo", "view"]:
            return self.private + "\n"
        return ""

    def boot(self, personal=False):
        argv = ["bootstrap_workspace.py", str(self.dest)] + (["--personal"] if personal else [])
        with patch.object(ws, "run", self.fake_run), patch.object(sys, "argv", argv):
            ws.main()

    def test_override_cli_private_rerun(self):
        (self.dest / "all.code-workspace").write_text(json.dumps({
            "folders": [{"path": "consumer_override"}], "settings": {"keep": 1}}))
        self.boot()
        self.assertEqual(self.clones, [
            "Rosetta-Foundation/rosetta_docs", "Rosetta-Foundation/rosetta_cli"])
        self.assertNotIn("alice/rosetta_chronicle_alice", self.clones)
        self.assertFalse(any("rosetta_chronicle_alice" in clone for clone in self.clones))
        data = json.loads((self.dest / "all.code-workspace").read_text())
        paths = [f["path"] for f in data["folders"]]
        self.assertIn("consumer_override", paths)
        self.assertIn("rosetta_cli", paths)
        self.assertNotIn("rosetta_chronicle_generated", paths)
        self.assertEqual(data["settings"]["keep"], 1)
        self.assertFalse((self.dest / "rosetta_chronicle_generated").exists())
        (self.dest / "notes.txt").write_text("local")
        self.clones.clear(); self.boot()
        self.assertEqual(self.clones, [])
        self.assertEqual((self.dest / "notes.txt").read_text(), "local")

    def test_wrong_origin(self):
        (self.dest / "rosetta_docs").mkdir()
        self.bad_origin["rosetta_docs"] = "https://github.com/other/rosetta_docs.git"
        with self.assertRaises(SystemExit):
            self.boot()

    def test_personal_requires_private(self):
        self.private = "false"
        with self.assertRaises(SystemExit):
            self.boot(personal=True)

    def test_personal_clones_chronicle_alice(self):
        self.boot(personal=True)
        self.assertIn("alice/rosetta_chronicle_alice", self.clones)
        self.assertTrue((self.dest / "rosetta_chronicle_alice").exists())
        self.assertEqual(self.clones, [
            "Rosetta-Foundation/rosetta_docs", "Rosetta-Foundation/rosetta_cli",
            "alice/rosetta_chronicle_alice"])

    def test_symlink_escape(self):
        outside = self.base / "out.json"; outside.write_text("{}")
        (self.dest / "all.code-workspace").symlink_to(outside)
        with self.assertRaises(SystemExit):
            self.boot()


if __name__ == "__main__":
    unittest.main()
