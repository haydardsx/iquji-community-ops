"""验证安装后的启动诊断仅输出固定分类和进程状态。"""

from pathlib import Path
import os
import tempfile
import unittest
from unittest.mock import Mock, patch

from smoke_desktop import linux_sandbox_state, startup_failure, wait_ready


class StartupDiagnosticsTests(unittest.TestCase):
    def test_early_exit_combines_categories_without_exposing_raw_logs(self):
        with tempfile.TemporaryDirectory() as directory:
            work = Path(directory)
            host = work / "desktop.log"
            host.write_bytes(b"error while loading shared libraries /example/private/library.so")
            cef = work / "cef.log"
            cef.write_bytes(b"No usable sandbox! bearer=example-token")
            process = Mock(poll=Mock(return_value=-5))
            with self.assertRaises(RuntimeError) as failure:
                wait_ready(process, work, "未就绪", [host, cef, work / "missing.log"])
            self.assertEqual(str(failure.exception),
                             "未就绪（退出码 -5，分类 cef-sandbox, dynamic-loader, signal-trap，日志 desktop=written,cef=written,runtime=missing）")

    def test_unknown_when_no_known_marker_and_process_is_running(self):
        with tempfile.TemporaryDirectory() as directory:
            log = Path(directory) / "desktop.log"
            log.write_bytes(b"panicked at" + b"x" * (256 * 1024))
            process = Mock(poll=Mock(return_value=None))
            self.assertEqual(str(startup_failure("未就绪", process, [log])),
                             "未就绪（仍在运行，分类 unknown，日志 desktop=written）")

    def test_trap_and_gtk_log_are_classified_without_exposing_content(self):
        with tempfile.TemporaryDirectory() as directory:
            log = Path(directory) / "desktop.log"
            log.write_bytes(b"unclassified private runner path")
            process = Mock(poll=Mock(return_value=-5))
            result = startup_failure("未就绪", process, [log])
            self.assertEqual(result.args[0], "未就绪（退出码 -5，分类 signal-trap，日志 desktop=written）")
            self.assertNotIn("private runner path", str(result))

    def test_gtk_fatal_marker_uses_fixed_category(self):
        with tempfile.TemporaryDirectory() as directory:
            log = Path(directory) / "desktop.log"
            log.write_bytes(b"(process:19): Gtk-CRITICAL **: private runner path")
            process = Mock(poll=Mock(return_value=-5))
            result = startup_failure("未就绪", process, [log])
            self.assertIn("display, signal-trap", str(result))
            self.assertNotIn("private runner path", str(result))

    def test_chromium_fatal_and_source_use_fixed_categories(self):
        with tempfile.TemporaryDirectory() as directory:
            log = Path(directory) / "cef.log"
            log.write_bytes(b"[123:456:0101/000000.001:FATAL:zygote_host_impl_linux.cc:42] "
                            b"Failed to receive hello message from zygote: private data")
            process = Mock(poll=Mock(return_value=-5))
            result = startup_failure("未就绪", process, [log])
            self.assertIn("cef-check", str(result))
            self.assertIn("cef-sandbox-source", str(result))
            self.assertIn("cef-sandbox-zygote-handshake", str(result))
            self.assertIn("zygote_host_impl_linux.cc:42", str(result))
            self.assertNotIn("private data", str(result))

    def test_sandbox_warning_is_not_attributed_to_unrelated_fatal(self):
        with tempfile.TemporaryDirectory() as directory:
            log = Path(directory) / "cef.log"
            log.write_bytes(b"[123:WARNING:zygote_host_impl_linux.cc(42)] unexpected zygote\n"
                            b"[123:FATAL:another_source.cc(10)] Failed to launch zygote process")
            process = Mock(poll=Mock(return_value=-5))
            result = startup_failure("未就绪", process, [log])
            self.assertIn("cef-check", str(result))
            self.assertNotIn("cef-sandbox-source", str(result))
            self.assertNotIn("cef-sandbox-zygote-launch", str(result))
            self.assertNotIn("CEF 位置", str(result))

    @unittest.skipUnless(hasattr(os, "ST_NOSUID"), "需要 statvfs")
    def test_linux_sandbox_snapshot_emits_only_fixed_states(self):
        process = Mock(poll=Mock(return_value=-5))
        with (patch("smoke_desktop.os.statvfs", return_value=Mock(f_flag=os.ST_NOSUID)),
              patch("smoke_desktop.os.access", return_value=True),
              patch("smoke_desktop.Path.read_text", side_effect=["Name:\ttest\nNoNewPrivs:\t1\n", "1\n"]),
              patch.dict(os.environ, {"CHROME_DEVEL_SANDBOX": "/example/private/helper"})):
            sandbox = linux_sandbox_state(Path("/example/private/host"))
        with self.assertRaisesRegex(RuntimeError, r"Linux 沙箱 nosuid=yes,no-new-privs=yes,"
                                   r"apparmor-userns=restricted,helper=executable,helper-override=set"):
            wait_ready(process, Path("/example/private/state"), "未就绪", [], sandbox)
        self.assertNotIn("/example/private", sandbox)
