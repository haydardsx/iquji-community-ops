"""验证客户端许可、Windows 宿主选择和 Linux 安装包路径处理。"""

import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, patch

from verify_desktop import (CLIENT_PACKAGES, check_build_paths, installed, linux_bundle_name,
                            sanitize_linux_package, verify_client_notices, verify_linux_host,
                            verify_linux_launcher, windows_host)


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


class LinuxHostTests(unittest.TestCase):
    def setUp(self):
        self.host = Mock()
        self.binary = Path("/usr/share/Example-App/iquops-desktop")
        self.host.resolve.return_value = self.binary
        self.host.is_symlink.return_value = True
        self.bundle_name = "Example-App"
        self.helper = Mock(st_mode=0o104755, st_uid=0, st_gid=0)
        self.loaded = "  libcef.so => /usr/share/Example-App/libcef.so (0xabc)\n"

    def check_host(self):
        with (
            patch.object(Path, "is_file", return_value=True),
            patch.object(Path, "is_symlink", return_value=False),
            patch.object(Path, "exists", return_value=True),
            patch.object(Path, "lstat", return_value=self.helper),
            patch("verify_desktop.subprocess.run", return_value=Mock(returncode=0, stdout=self.loaded)),
        ):
            verify_linux_host(self.host, self.bundle_name)

    def test_accepts_sandbox_compatible_directory(self):
        self.check_host()

    def test_rejects_legacy_path_containing_spaces(self):
        self.host.resolve.return_value = Path("/usr/share/Example App/iquops-desktop")
        with self.assertRaisesRegex(RuntimeError, "CEF 宿主"):
            self.check_host()

    def test_rejects_unusable_sandbox_helper(self):
        for mode, uid in [(0o100755, 0), (0o104755, 1000), (0o124755, 0)]:
            with self.subTest(mode=mode, uid=uid), self.assertRaisesRegex(RuntimeError, "沙箱助手"):
                self.helper.st_mode, self.helper.st_uid = mode, uid
                self.check_host()

    def test_rejects_missing_or_external_library(self):
        for self.loaded in ["libcef.so => not found", "libcef.so => /usr/lib/libcef.so (0xabc)"]:
            with self.subTest(loaded=self.loaded), self.assertRaises(RuntimeError):
                self.check_host()


class LinuxBundleTests(unittest.TestCase):
    def test_linux_config_requires_space_free_runtime_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            config = root / "tauri.linux.conf.json"
            for name in ["Example App", "./Example", "Example\tApp"]:
                with self.subTest(name=name), self.assertRaisesRegex(RuntimeError, "CEF 目录名称"):
                    config.write_text(json.dumps({"productName": name}), encoding="utf8")
                    linux_bundle_name(root)
            config.write_text(json.dumps({"productName": "Example-App"}), encoding="utf8")
            self.assertEqual(linux_bundle_name(root), "Example-App")

    def test_launcher_preserves_display_name_and_executable(self):
        with tempfile.TemporaryDirectory() as directory:
            launcher = Path(directory) / "Example-App.desktop"
            data = ("[Desktop Entry]\nName=Example App\nExec=iquops-desktop\nIcon=iquops-desktop\n"
                    "StartupWMClass=iquops-desktop\nType=Application\nTerminal=false\n")
            launcher.write_text(data, encoding="utf8")
            verify_linux_launcher(launcher, "Example App")
            for old_entry, invalid_entry in [("Name=Example App", "Name=Example-App"),
                                             ("Exec=iquops-desktop", "Exec=another-program"),
                                             ("Icon=iquops-desktop", "Icon=another-icon")]:
                with self.subTest(entry=old_entry), self.assertRaisesRegex(RuntimeError, "桌面启动器"):
                    launcher.write_text(data.replace(old_entry, invalid_entry), encoding="utf8")
                    verify_linux_launcher(launcher, "Example App")

    def test_installed_package_rejects_debian_package_name_drift(self):
        with (patch("verify_desktop.platform.system", return_value="Linux"),
              patch("verify_desktop.linux_bundle_name", return_value="Example-App"),
              patch("verify_desktop.output", return_value="example-app"),
              patch("verify_desktop.subprocess.run") as run):
            with self.assertRaisesRegex(RuntimeError, "Debian 包元数据"), installed(
                    Path("example.deb"), Path("work"), {"version": "1.0.0"}):
                self.fail("不得安装包名错误的 Debian 包")
            run.assert_not_called()


@unittest.skipUnless(shutil.which("dpkg-deb") and shutil.which("md5sum"), "需要 dpkg-deb 和 md5sum")
class LinuxPackageTests(unittest.TestCase):
    plugin = "usr/lib/Example-App/gstreamer-1.0/libgsttauriasset.so"
    original = b"\x7fELF\x00" + b"/example/dev/.cargo/registry/src/example/src/lib.rs\x00" * 5
    digest = hashlib.sha256(original).hexdigest()

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.package = self.root / "example.deb"
        self.work = self.root / "work"
        self.work.mkdir()
        self.payload = self.root / "payload"
        (self.payload / "DEBIAN").mkdir(parents=True)
        (self.payload / "DEBIAN/control").write_text(
            "Package: example\nVersion: 1.0.0\nArchitecture: amd64\nMaintainer: Example\nDescription: Example\n")
        library = self.payload / self.plugin
        library.parent.mkdir(parents=True)
        library.write_bytes(self.original)
        self.other = library.with_name("other.so")
        self.other.write_bytes(b"/example/dev/work/example")
        self.manifest = self.payload / "DEBIAN/md5sums"
        self.manifest.write_text(self.record(library) + self.record(self.other))

    def record(self, file):
        digest = hashlib.md5(file.read_bytes(), usedforsecurity=False).hexdigest()
        return f"{digest}  {file.relative_to(self.payload)}\n"

    def build(self):
        subprocess.run(["dpkg-deb", "--root-owner-group", "--build", self.payload, self.package], check=True,
                       stdout=subprocess.DEVNULL)

    def test_remaps_only_verified_plugin_and_updates_checksum(self):
        self.build()
        with patch("verify_desktop.GST_PLUGIN_SHA256", self.digest):
            sanitize_linux_package(self.package, self.work)
        unpacked = self.root / "unpacked"
        subprocess.run(["dpkg-deb", "--raw-extract", self.package, unpacked], check=True)
        mapped = unpacked / self.plugin
        self.assertEqual(mapped.read_bytes(), self.original.replace(b"/example/dev", b"<build-root>"))
        self.assertEqual(mapped.stat().st_size, len(self.original))
        subprocess.run(["md5sum", "--check", "--quiet", "DEBIAN/md5sums"], cwd=unpacked, check=True)
        with patch.object(Path, "home", return_value=Path("/example/dev")):
            check_build_paths([mapped])
            with self.assertRaisesRegex(RuntimeError, "other.so"):
                check_build_paths(unpacked.rglob("*.so"))

    def test_changed_plugin_is_rejected_without_replacing_package(self):
        self.build()
        before = self.package.read_bytes()
        with self.assertRaisesRegex(RuntimeError, "上游版本不符"):
            sanitize_linux_package(self.package, self.work)
        self.assertEqual(self.package.read_bytes(), before)

    def test_rejects_missing_or_stale_debian_checksum(self):
        self.manifest.write_text(self.record(self.other))
        self.build()
        with patch("verify_desktop.GST_PLUGIN_SHA256", self.digest):
            with self.assertRaisesRegex(RuntimeError, "Debian 校验记录"):
                sanitize_linux_package(self.package, self.work)


if __name__ == "__main__":
    unittest.main()
