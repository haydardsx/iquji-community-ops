"""安装验收必须拒绝漏收依赖或缺少许可正文的客户端。"""

import copy
import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from verify_desktop import (CLIENT_PACKAGES, sanitize_linux_package, verify_client_notices,
                            windows_host)


class ClientNoticeTests(unittest.TestCase):
    def setUp(self):
        self.dependencies = dict.fromkeys(CLIENT_PACKAGES, "1.0.0")
        self.text = "Example dependency license text"
        self.digest = hashlib.sha256(self.text.encode("utf8")).hexdigest()
        self.notices = {
            "components": {f"{name}@1.0.0": [self.digest] for name in CLIENT_PACKAGES},
            "notices": {self.digest: self.text},
        }

    def test_complete_client_and_unused_dependency(self):
        verify_client_notices(self.notices, self.dependencies | {"unused-package": "1.0.0"})

    def test_vite_only_bundle_is_rejected(self):
        self.notices["components"] = {"vite@1.0.0": [self.digest]}
        with self.assertRaisesRegex(RuntimeError, "客户端缺少直接依赖许可"):
            verify_client_notices(self.notices, self.dependencies)

    def test_missing_or_wrong_dependency_version(self):
        for component in (None, "react@0.9.0"):
            with self.subTest(component=component):
                notices = copy.deepcopy(self.notices)
                del notices["components"]["react@1.0.0"]
                if component:
                    notices["components"][component] = [self.digest]
                with self.assertRaisesRegex(RuntimeError, "客户端缺少直接依赖许可：react"):
                    verify_client_notices(notices, self.dependencies)

    def test_invalid_notice_reference_or_text(self):
        for refs, texts in (([], {self.digest: self.text}), (["missing"], {}),
                            ([self.digest], {self.digest: ""}),
                            ([self.digest], {self.digest: "changed license text"})):
            with self.subTest(refs=refs, texts=texts):
                notices = copy.deepcopy(self.notices)
                notices["components"]["react@1.0.0"] = refs
                notices["notices"] = texts
                with self.assertRaises(RuntimeError):
                    verify_client_notices(notices, self.dependencies)


class WindowsHostTests(unittest.TestCase):
    def test_selects_declared_host_when_installer_has_other_executables(self):
        with tempfile.TemporaryDirectory() as directory:
            install_dir = Path(directory)
            host = install_dir / "iquops-desktop.exe"
            host.touch()
            (install_dir / "uninstall.exe").touch()
            (install_dir / "cef_helper.exe").touch()

            self.assertEqual(windows_host(install_dir), host)

    def test_rejects_missing_host_and_ignores_nested_executable(self):
        with tempfile.TemporaryDirectory() as directory:
            install_dir = Path(directory)
            with self.assertRaisesRegex(RuntimeError, "无法确定 Windows 桌面宿主"):
                windows_host(install_dir)

            (install_dir / "iquops-desktop.exe").touch()
            # glob 只遍历安装根目录，额外可执行文件不得混淆宿主判断。
            (install_dir / "runtime").mkdir()
            (install_dir / "runtime" / "iquops-desktop.exe").touch()
            self.assertEqual(windows_host(install_dir), install_dir / "iquops-desktop.exe")


class LinuxPackageTests(unittest.TestCase):
    def test_strips_only_debug_data_from_cef_helper_and_repackages(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            package = root / "ops.deb"
            package.touch()
            work = root / "work"
            work.mkdir()

            def run(command, check):
                if command[:2] == ["dpkg-deb", "--raw-extract"]:
                    extracted = Path(command[3])
                    helper = extracted / "usr/lib/ops/libgsttauriasset.so"
                    helper.parent.mkdir(parents=True)
                    helper.touch()
                elif command[:2] == ["dpkg-deb", "--build"]:
                    Path(command[3]).touch()

            with patch("verify_desktop.subprocess.run", side_effect=run) as invoke:
                sanitize_linux_package(package, work)

            self.assertEqual(invoke.call_args_list[1].args[0][:2], ["strip", "--strip-debug"])
            self.assertEqual(invoke.call_args_list[1].args[0][-1].name, "libgsttauriasset.so")
            self.assertEqual(invoke.call_args_list[2].args[0][:2], ["dpkg-deb", "--build"])

if __name__ == "__main__":
    unittest.main()
