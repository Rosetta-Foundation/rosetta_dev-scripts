import datetime as dt
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import idle_approval as job


def group(*items):
    return dict(pageInfo=dict(hasNextPage=False), nodes=list(items))


def ready():
    review = dict(author=dict(login="captain", __typename="User"), state="APPROVED",
                  commit=dict(oid="a"))
    contexts = group(dict(name="test", status="COMPLETED", conclusion="SUCCESS"))
    commit = dict(oid="a", statusCheckRollup=dict(state="SUCCESS", contexts=contexts))
    return dict(state="OPEN", isDraft=False, isCrossRepository=False, baseRefName="main",
                author=dict(login=job.BOT, __typename="Bot"), headRefOid="a",
                reviewDecision="APPROVED", mergeStateStatus="CLEAN", mergeable="MERGEABLE",
                comments=dict(totalCount=0), latestReviews=group(review), reviews=group(),
                reviewThreads=group(), commits=group(dict(commit=commit)))


def event():
    key = job.ORG + "/rosetta_cli#9"
    return dict(kind="pr_approve", dedupeKey=key + "-approved",
                createdAt=dt.datetime.now(dt.timezone.utc).isoformat(),
                data=dict(signal="approved", target=key, repo=key.split("#")[0], number=9))


class Tests(unittest.TestCase):
    def test_eligibility(self):
        for key, value in dict(state="CLOSED", isDraft=True, isCrossRepository=True,
                               baseRefName="other", reviewDecision="CHANGES_REQUESTED",
                               headRefOid="other", mergeStateStatus="BLOCKED",
                               mergeable="CONFLICTING", author=None,
                               comments=dict(totalCount=1), latestReviews=group(),
                               reviews=group(dict(body="please fix")),
                               reviewThreads=group(dict(isResolved=False))).items():
            with self.subTest(key=key):
                self.assertNotEqual(job.gate({**ready(), key: value}, "captain", set()), "ready")
        self.assertNotEqual(job.gate(ready(), "other", set()), "ready")
        self.assertNotEqual(job.gate(ready(), "captain", {"DCO"}), "ready")
        self.assertEqual(job.gate(ready(), "captain", {"test"}), "ready")

    def test_missing_and_incomplete(self):
        p = ready()
        r = p["commits"]["nodes"][0]["commit"]["statusCheckRollup"]
        r["contexts"]["nodes"][0]["conclusion"] = "SKIPPED"
        self.assertNotEqual(job.gate(p, "captain", set()), "ready")
        p["reviewThreads"]["pageInfo"]["hasNextPage"] = True
        with self.assertRaises(ValueError):
            job.gate(p, "captain", set())

    def test_authority(self):
        def owner(state, repo, org):
            def api(path):
                if "workflows" in path:
                    return dict(total_count=1, workflows=[dict(
                        path=".github/workflows/addi-merge-on-approve.yml", state=state)])
                value = org if path.startswith("orgs/") else repo
                rows = [] if value is None else [dict(name="ADDI_MERGE_ON_APPROVE", value=value)]
                return dict(total_count=len(rows), variables=rows)
            return job.authority(api, "repos/test")
        for state in job.DISABLED:
            self.assertEqual(owner(state, "true", None), "local")
        self.assertEqual(owner("active", None, "true"), "actions")
        self.assertEqual(owner("unknown", None, "true"), "unknown-authority")
        self.assertEqual(owner("active", "false", "true"), "local")
        self.assertEqual(owner(None, None, None), "local")

    def test_scope(self):
        wake = event()
        self.assertEqual(job.target(wake, 0), ("rosetta_cli", 9))
        self.assertIsNone(job.target(wake, job.time.time() + 60))
        for key, value in dict(repo="other/rosetta_cli", number=-2, target="fake",
                               signal="changes_requested").items():
            self.assertIsNone(job.target({**wake, "data": {**wake["data"], key: value}}, 0))

    def test_process(self):
        merges = []
        snapshots = []
        def gh(*args):
            if args[0] == "pr":
                merges.append(args)
                return ""
            if args[1] == "graphql":
                return json.dumps(dict(data=dict(viewer=dict(login=job.BOT+"[bot]"),
                                                 repository=dict(pullRequest=snapshots.pop(0)))))
            if "rules" in args[1]:
                return "[]"
            return json.dumps(dict(protection=dict(required_status_checks=dict(contexts=["test"]))))
        with patch.object(job, "authority", return_value="local"):
            snapshots.extend([ready(), ready()])
            self.assertEqual(job.process(gh, "rosetta_cli", 9, "captain", False), "ready")
            snapshots.extend([ready(), {**ready(), "reviewDecision": "CHANGES_REQUESTED"}])
            self.assertNotEqual(job.process(gh, "rosetta_cli", 9, "captain", True), "ready")
            self.assertFalse(merges)
            snapshots.extend([ready(), ready(), dict(state="MERGED")])
            self.assertEqual(job.process(gh, "rosetta_cli", 9, "captain", True), "MERGED")
            self.assertEqual(merges, [("pr", "merge", "9", "-R", job.ORG+"/rosetta_cli",
                                       "--merge", "--match-head-commit", "a")])

    def test_inbox(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(job, "process") as handle, \
                patch.object(job, "sync", return_value="synced"), patch.object(job.subprocess, "run"):
            root = Path(tmp)
            (root/"pending").mkdir()
            wake = root/"pending/pr_approve-Rosetta-Foundation-rosetta_cli-9-approved.json"
            wake.write_text(json.dumps(event()))
            config = dict(since=0, reviewer="captain", workspace=tmp)
            def tick():
                job.tick(config, True, root, root, lambda: object())
            handle.side_effect = [OSError(), "MERGED"]
            tick()
            self.assertTrue(wake.exists())
            with patch.object(job.time, "time", return_value=job.time.time()+120):
                tick()
                tick()
            self.assertFalse(wake.exists())
            self.assertEqual(handle.call_count, 2)


if __name__ == "__main__":
    unittest.main()
