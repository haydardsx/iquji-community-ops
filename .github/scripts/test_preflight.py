"""覆盖影响范围与资源守卫，验证未知输入走全量检查。"""
import unittest
from unittest.mock import patch

from preflight import BUILD_INPUTS, GUIDES, changes, check_inputs, check_staged, classify, validate_assets, workflow_mode


def diff(*names):
    return [(name, "100644", "100644") for name in names]


class PreflightTests(unittest.TestCase):
    def test_delete_and_add_are_both_classified(self):
        raw = ":100644 000000 abc def D\0server/go.sum\0:000000 100644 abc def A\0README.md\0"
        with patch("preflight.git", return_value=raw):
            self.assertEqual(classify(changes("base", "head")), "full")

    def test_malformed_staged_configuration(self):
        with patch("preflight.subprocess.check_output", return_value=b"{"), self.assertRaises(ValueError):
            check_staged("tree", diff("config/app/app.json"))

    def test_known_modules(self):
        for name, mode in (("docs/plugins/README.md", "docs"), ("client/src/app/App.tsx", "web"),
                           ("server/internal/application/example.go", "server"), ("agent/main.go", "agent")):
            with self.subTest(name=name):
                self.assertEqual(classify(diff(name, "README.md")), mode)

    def test_complete_checks(self):
        for name in ("client/bun.lock", "agent/go.sum", "server/go.mod", "desktop/Cargo.lock",
                     ".github/workflows/desktop.yml", "config/app/app.json", "CHANGELOG.md", "other"):
            self.assertEqual(classify(diff(name)), "full")
        self.assertEqual(classify([]), "full")
        self.assertEqual(classify([("README.md", "100644", "120000")]), "full")
        self.assertEqual(classify(diff("client/src/app/App.tsx", "agent/test.go")), "full")
        self.assertEqual(workflow_mode(None, diff("README.md")), "full")
        self.assertEqual(workflow_mode({"head": {"ref": "release/1.2.3"}}, diff("README.md")), "full")

    def test_build_inputs_and_resource_modes(self):
        for name in ("agent/go.sum", "server/go.mod", "desktop/Cargo.lock", "client/bun.lock"):
            self.assertIn(name, BUILD_INPUTS)
        rows = ["100644 blob abc\t" + item for item in sorted(BUILD_INPUTS)]
        self.assertEqual(check_inputs(rows), BUILD_INPUTS)
        for row in rows:
            with self.assertRaises(ValueError):
                check_inputs([value for value in rows if value != row])
        for name in ("agent/go.sum", "resources/screenshots/guide.png", "server/resources/runtime/config"):
            with self.assertRaises(ValueError):
                check_inputs(rows + ["120000 blob abc\t" + name])

    def test_assets_must_be_referenced(self):
        shot = "resources/screenshots/example.png"
        validate_assets({shot, "server/resources/runtime/file"}, {guide: {shot} for guide in GUIDES})
        for filename in (shot, "resources/other.txt", "resources/screenshots/draft.md", "server/resources/memo"):
            with self.assertRaises(ValueError):
                validate_assets({filename}, {"README.md": {shot}})
