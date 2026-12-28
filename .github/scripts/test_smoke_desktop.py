"""验证安装后的启动诊断仅输出固定分类和进程状态。"""

from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock

from smoke_desktop import startup_failure, wait_ready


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
            self.assertEqual(str(failure.exception), "未就绪（退出码 -5，分类 cef-sandbox, dynamic-loader）")

    def test_unknown_when_no_known_marker_and_process_is_running(self):
        with tempfile.TemporaryDirectory() as directory:
            log = Path(directory) / "desktop.log"
            log.write_bytes(b"panicked at" + b"x" * (256 * 1024))
            process = Mock(poll=Mock(return_value=None))
            self.assertEqual(str(startup_failure("未就绪", process, [log])), "未就绪（仍在运行，分类 unknown）")
