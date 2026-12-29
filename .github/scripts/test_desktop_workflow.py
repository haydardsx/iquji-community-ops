"""核对主线证据、快速检查和安装验收各自的触发条件。"""
import json
import os
from pathlib import Path
from subprocess import CompletedProcess
import unittest
from unittest.mock import patch

import release_branch
from check_boundaries import check_result, review, review_paths
from preflight import verify_target
from verify_desktop import TARGETS


class Workflow(unittest.TestCase):
    def test_main_check_evidence(self):
        repo, sha = "example/project", "a" * 40
        run = {"status": "completed", "conclusion": "success", "event": "push", "head_branch": "main",
               "path": ".github/workflows/desktop.yml", "repository": {"full_name": repo}, "id": 17,
               "head_sha": sha, "run_number": 10, "run_attempt": 2}
        jobs = [{"name": name, "conclusion": "success", "head_sha": sha}
                for name in ("Verify source and select checks", "Web, Go and Jenkins tests")]

        def check(runs, evidence):
            with patch.dict(os.environ, {"GITHUB_REPOSITORY": repo}), patch.object(
                    release_branch, "api", side_effect=[{"workflow_runs": runs}, {"jobs": evidence}]) as api:
                release_branch.require_main_checks(sha)
                api.assert_called_with("actions/runs/17/attempts/2/jobs?per_page=100")

        check([run], jobs)
        for change in ({"head_sha": "b" * 40}, {"head_branch": "topic"}, {"event": "pull_request"},
                       {"path": ".github/workflows/test.yml"}, {"repository": {"full_name": "example/fork"}},
                       {"status": "queued"}, {"conclusion": "failure"}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                check([run | change], jobs)
        with self.assertRaises(ValueError):
            check([run, run | {"run_attempt": 3, "conclusion": "failure"}], jobs)
        for evidence in (jobs[:1], [jobs[0], jobs[1] | {"conclusion": "skipped"}],
                         [jobs[0], jobs[1] | {"head_sha": "c" * 40}]):
            with self.subTest(evidence=evidence), self.assertRaises(ValueError):
                check([run], evidence)

    def test_native_build_only_on_release(self):
        workflow = Path(".github/workflows/desktop.yml").read_text(encoding="utf-8")
        checks, packaging = workflow.split("\n  package:\n")
        self.assertIn("  push:\n    branches: [main]\n", checks)
        self.assertIn("name: Package ${{ matrix.target }}", checks)
        self.assertNotIn("desktop:build", checks)
        self.assertTrue(packaging.startswith("    if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')\n"))
        self.assertIn("    needs: [scope, package]", packaging)
        self.assertIn("verify_desktop.py", packaging)
        self.assertIn("attest-build-provenance@", packaging)
        for target in TARGETS:
            self.assertIn(target, checks)
            self.assertIn(target, packaging)
            verify_target(target)

    def test_source_warning_preserves_real_errors(self):
        for lines, expected in [(600, None), (601, "请评估"), (800, "请评估"), (801, "重点审查"),
                                (1000, "重点审查"), (1001, "必须进行结构审查")]:
            if expected is None:
                self.assertIsNone(review(lines))
            else:
                self.assertIn(expected, review(lines))
        row = {"level": "error", "event": "tool.community_check_failed", "errorCode": "COMMUNITY_BOUNDARY_FAILED",
               "message": "example.go: 源码超过 600 行"}

        def passed(*rows, code=1):
            result = CompletedProcess([], code, stderr="\n".join(json.dumps(entry) for entry in rows))
            return check_result(result, {"example.go": 701})

        self.assertTrue(passed(row))
        self.assertTrue(passed(code=0))
        self.assertFalse(passed())
        self.assertFalse(passed(row, code=2))
        self.assertFalse(passed(row, row | {"message": "example.go: 不得提交符号链接"}))
        self.assertFalse(passed(row | {"message": "other.go: 源码超过 600 行"}))
        self.assertFalse(passed(row | {"errorCode": "UNKNOWN"}))
        self.assertFalse(passed("unexpected"))
        self.assertIsNone(review_paths(""))
        with patch("check_boundaries.subprocess.run", return_value=CompletedProcess([], 1)):
            self.assertIsNone(review_paths("a" * 40))
        with patch("check_boundaries.subprocess.run", return_value=CompletedProcess([], 0, "changed.go\0")):
            self.assertIn("changed.go", review_paths("a" * 40))
            self.assertNotIn("example.go", review_paths("a" * 40))
