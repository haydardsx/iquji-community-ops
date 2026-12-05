"""安装验收必须拒绝漏收依赖或缺少许可正文的客户端。"""

import copy
import hashlib
import unittest

from verify_desktop import CLIENT_PACKAGES, verify_client_notices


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


if __name__ == "__main__":
    unittest.main()
