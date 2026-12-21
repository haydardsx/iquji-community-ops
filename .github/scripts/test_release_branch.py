"""覆盖发布分支、维护改动和标签来源。"""
import copy
import os
import unittest
from unittest.mock import patch

import release_branch as policy


REPO = "example/project"
HEAD = "a" * 40
BASE = "b" * 40


def pull(source, target):
    return {"head": {"ref": source, "sha": HEAD, "repo": {"full_name": REPO}},
            "base": {"ref": target, "sha": BASE, "repo": {"full_name": REPO}}}


class ReleasePolicyTests(unittest.TestCase):
    def test_stable_branch_names(self):
        self.assertEqual(policy.release_version("release/0.2.0"), "0.2.0")
        for invalid in ("release/0.02.0", "release/v1.2.3", "release/1.2", "release/1.2.3-rc1", "main"):
            self.assertIsNone(policy.release_version(invalid))

    def test_version_and_same_repository(self):
        change = pull("release/1.2.3", "main")
        with patch.object(policy, "frozen", return_value=True), patch.object(policy, "check_version") as check:
            policy.validate_pull(change, REPO)
            check.assert_called_once_with("1.2.3")
        with patch.object(policy, "frozen", return_value=False), self.assertRaises(ValueError):
            policy.validate_pull(change, REPO)
        change["head"]["repo"]["full_name"] = "example/fork"
        with self.assertRaises(ValueError):
            policy.validate_pull(change, REPO)

    def test_product_and_maintenance(self):
        change = pull("docs/versioning", "main")
        def entry(name, mode=b"100644"):
            return b":000000 " + mode + b" 0000000 1234567 A\0" + name + b"\0"
        for diff, allowed in ((entry(b"README.md"), True), (entry(b".github/workflows/ci.yml"), True),
                              (entry(b"docs/work.md")+entry(b"main.py"), False), (entry(b"README.md", b"120000"), False),
                              (entry(b"Cargo.toml"), False), (entry(b"package.json"), False)):
            with self.subTest(diff=diff), patch.object(policy.subprocess, "check_output", return_value=diff):
                if allowed:
                    policy.validate_pull(change, REPO)
                else:
                    with self.assertRaises(ValueError):
                        policy.validate_pull(change, REPO)

    def test_retire_known_metadata_only(self):
        for name, blob in policy.RETIRED_METADATA.items():
            entry = b":100644 000000 " + blob + b" 0000000 D\0" + name.encode() + b"\0"
            for change, allowed in (
                    (entry, True),
                    (entry.replace(blob, b"0" * 40), False),
                    (entry.replace(b"100644 ", b"120000 "), False),
                    (entry.replace(b"000000 ", b"100644 ", 1), False),
                    (entry.replace(name.encode(), b"client/package.json"), False),
                    (entry + entry.replace(name.encode(), b"server/go.sum"), False)):
                with self.subTest(file=name), patch.object(policy.subprocess, "check_output", return_value=change):
                    self.assertEqual(policy.maintenance(BASE, HEAD), allowed)

    def test_plugin_guides_move_together_unchanged(self):
        rows = []
        for name in sorted(policy.PLUGIN_GUIDES):
            rows.append(b":100644 000000 abc def D\0" + name.encode() + b"\0")
            rows.append(b":000000 100644 def abc A\0" + name.replace("resources/", "docs/").encode() + b"\0")
        move = b"".join(rows)
        for change, allowed in ((move, True), (b"".join(rows[:2]), False), (b"".join(rows[:3]), False),
                                (move.replace(b"def abc A", b"def xyz A", 1), False),
                                (move.replace(b"000000 100644", b"000000 120000", 1), False),
                                (move.replace(b"000000 100644", b"100644 100644", 1), False)):
            with self.subTest(change=change), patch.object(policy.subprocess, "check_output", return_value=change):
                self.assertEqual(policy.maintenance(BASE, HEAD), allowed)

    def test_archived_branch_rejects_integrations(self):
        integration = pull("fix/panel", "release/1.2.3")
        with patch.object(policy, "api", return_value=[]):
            policy.validate_pull(integration, REPO)
        merged = dict(pull("release/1.2.3", "main"), merged_at="date")
        with patch.object(policy, "api", return_value=[merged]), self.assertRaises(ValueError):
            policy.validate_pull(integration, REPO)

    def test_tag_requires_actual_merge_and_original_branch_tip(self):
        merged = dict(pull("release/1.2.3", "main"), merged_at="date", merge_commit_sha=BASE)
        with patch.dict(os.environ, {"GITHUB_REPOSITORY": REPO}):
            with patch.object(policy, "api", return_value=[merged]), patch.object(policy, "frozen", return_value=True) as frozen:
                self.assertTrue(policy.merged_release(BASE, "1.2.3"))
                frozen.assert_called_once_with("release/1.2.3", HEAD)
            for field, value in (("merge_commit_sha", HEAD), ("merged_at", None)):
                with patch.object(policy, "api", return_value=[dict(merged, **{field: value})]):
                    self.assertFalse(policy.merged_release(BASE, "1.2.3"))
            for side, key, value in (("base", "ref", "trunk"), ("head", "ref", "release/0.1.0"),
                                      ("head", "repo", None), ("base", "repo", {"full_name": "example/fork"})):
                other = copy.deepcopy(merged)
                other[side][key] = value
                with patch.object(policy, "api", return_value=[other]):
                    self.assertFalse(policy.merged_release(BASE, "1.2.3"))
            with patch.object(policy, "api", return_value=[merged]), patch.object(policy, "frozen", return_value=False):
                self.assertFalse(policy.merged_release(BASE, "1.2.3"))

    def test_freeze_requires_one_exact_active_ruleset_and_unchanged_tip(self):
        branch = "release/1.2.3"
        active = [{"ruleset_id": 11, "ruleset_source_type": "Repository", "ruleset_source": REPO, "type": kind}
                  for kind in ("update", "deletion", "non_fast_forward")]
        rule = {"target": "branch", "enforcement": "active", "bypass_actors": [],
                "conditions": {"ref_name": {"include": ["refs/heads/" + branch], "exclude": []}}}
        tip = {"object": {"type": "commit", "sha": HEAD}}
        with patch.dict(os.environ, {"GITHUB_REPOSITORY": REPO}):
            for rules, detail, ref, expected in (
                (active, rule, tip, True), (active[:-1], rule, tip, False),
                (active, dict(rule, bypass_actors=[{"actor_type": "Team"}]), tip, False),
                (active, dict(rule, conditions={"ref_name": {"include": ["refs/heads/release/*"], "exclude": []}}), tip, False),
                (active, rule, {"object": {"type": "commit", "sha": BASE}}, False),
            ):
                with patch.object(policy, "api", side_effect=[rules, detail, ref]):
                    self.assertEqual(policy.frozen(branch, HEAD), expected)

    def test_fork_development_contribution(self):
        change = pull("fix/panel", "release/1.2.3")
        change["head"]["repo"]["full_name"] = "example/fork"
        with patch.object(policy, "api", return_value=[]):
            policy.validate_pull(change, REPO)
