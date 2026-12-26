import importlib.util
import tempfile
import unittest
import zipfile
from pathlib import Path


MODULE = Path(__file__).with_name("compare-apks.py")
SPEC = importlib.util.spec_from_file_location("compare_apks", MODULE)
assert SPEC is not None and SPEC.loader is not None
COMPARE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(COMPARE)
FIXTURE = MODULE.resolve().parents[2] / "tests/fixtures/forge/measurement.zip"


class SignedPayloadTests(unittest.TestCase):
    def repack(self, target, mutate):
        with zipfile.ZipFile(FIXTURE) as source, zipfile.ZipFile(target, "w") as copy:
            changed = False
            for item in source.infolist():
                content = source.read(item)
                if mutate and not changed and content:
                    content = bytes([content[0] ^ 1]) + content[1:]
                    changed = True
                copy.writestr(item, content)
            if mutate:
                self.assertTrue(changed)

    def test_release_allows_the_same_payload_in_a_rewritten_zip(self):
        # INA-553: the privately signed APK must carry the payload that passed the hosted update.
        with tempfile.TemporaryDirectory() as tmp:
            copy = Path(tmp) / "same.apk"
            self.repack(copy, mutate=False)
            self.assertTrue(COMPARE.same_payload(FIXTURE, copy))

    def test_release_refuses_a_same_size_member_change(self):
        with tempfile.TemporaryDirectory() as tmp:
            copy = Path(tmp) / "changed.apk"
            self.repack(copy, mutate=True)
            self.assertFalse(COMPARE.same_payload(FIXTURE, copy))
