import base64
from contextlib import ExitStack
import errno
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import unittest

import entry

HERE = Path(__file__).resolve().parent


def disposable_bundle(folder):
    password = secrets.token_hex(24).encode()
    private, certificate = folder / "disposable.pem", folder / "certificate.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-subj", "/CN=Miko Crew disposable proof/", "-keyout", private, "-out", certificate],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    store = subprocess.check_output(["openssl", "pkcs12", "-export", "-name", "release", "-inkey", private,
                                     "-in", certificate, "-passout", "stdin"], input=password + b"\n")
    encoded = json.dumps({"pkcs12": base64.b64encode(store).decode(), "password": password.decode()})
    return encoded.encode(), certificate


# Owner: the approved offline signing boundary, including fixed paths and stdin-only transfer beyond Secrets ingress.
class BridgeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.root = Path(folder.name)
        cls.bundle, _ = disposable_bundle(cls.root)

    def test_broker_keeps_the_bundle_in_stdin_with_an_exact_command(self):
        with tempfile.TemporaryDirectory(dir=self.root) as scratch:
            folder = Path(scratch)
            result = folder / "digest"
            child = folder / "probe"
            child.write_text(f'''#!/usr/bin/python3 -I
import hashlib, os, sys
from pathlib import Path
assert sys.argv[1:] == ["-n", "-u", "miko-android-signer", "-g", "miko-android-signer", "--", "/usr/local/libexec/miko-android-signing/receive"]
assert "MIKO_ANDROID_SIGNING_KEY" not in os.environ and "MIKO_PROBE_ONLY" not in os.environ
assert not os.isatty(0)
Path({str(result)!r}).write_bytes(hashlib.sha256(sys.stdin.buffer.read()).digest())
print("probe output must not leave the broker")
print("probe errors must not leave the broker", file=sys.stderr)
''')
            child.chmod(0o700)
            broker = folder / "broker"
            subprocess.run(["cc", "-Wall", "-Wextra", "-Werror", "-O2", "-static",
                            f'-DMIKO_SUDO="{child}"', "-o", broker, HERE / "broker.c"], check=True)
            env = {"MIKO_ANDROID_SIGNING_KEY": self.bundle.decode(), "MIKO_PROBE_ONLY": "omit"}
            run = subprocess.run([broker], env=env, stdin=subprocess.DEVNULL, capture_output=True, check=True)
            self.assertEqual((run.stdout, run.stderr), (b"", b""))
            self.assertEqual(result.read_bytes(), hashlib.sha256(self.bundle).digest())
            result.unlink()
            forbidden = (([broker, "/tmp/key.json"], env), ([broker], {}),
                         ([broker], {**env, "GITHUB_ACTIONS": "true"}))
            for command, supplied in forbidden:
                refused = subprocess.run(command, env=supplied, stdin=subprocess.DEVNULL, capture_output=True)
                self.assertEqual(refused.returncode, 1)
                self.assertEqual(refused.stderr, b"The Android signing credential was not accepted.\n")
                self.assertFalse(result.exists())

    def test_receive_refuses_a_second_identity_and_a_symlink(self):
        with tempfile.TemporaryDirectory(dir=self.root) as scratch:
            folder = Path(scratch)
            other = folder / "other.json"
            other.write_text("Unchanged")
            key = folder / entry.KEY
            key.symlink_to(other)
            with entry.directory(folder) as private:
                with self.assertRaises(FileExistsError):
                    entry.receive(folder, private, self.bundle)
                self.assertEqual(other.read_text(), "Unchanged")
                key.unlink()
                entry.receive(folder, private, self.bundle)
                self.assertEqual(key.stat().st_mode & 0o777, 0o600)
                replacement = json.loads(self.bundle) | {"password": secrets.token_hex(24)}
                with self.assertRaises(FileExistsError):
                    entry.receive(folder, private, json.dumps(replacement).encode())
                self.assertEqual(key.read_bytes(), self.bundle)

    def test_fixed_directories_and_apk_slots_refuse_symlinks(self):
        with tempfile.TemporaryDirectory(dir=self.root) as scratch, ExitStack() as stack:
            folder = Path(scratch)
            for name in ("private", "in", "out"):
                (folder / name).mkdir()
            private, incoming, output = (folder / name for name in ("private", "in", "out"))
            private_fd, incoming_fd, output_fd = (stack.enter_context(entry.directory(path))
                                                  for path in (private, incoming, output))
            linked = folder / "linked"
            linked.symlink_to(incoming, target_is_directory=True)
            with self.assertRaises(OSError):
                stack.enter_context(entry.directory(linked))
            entry.receive(private, private_fd, self.bundle)
            outside = folder / "outside.apk"
            outside.write_bytes(b"not a staging slot")
            (incoming / entry.UNSIGNED).symlink_to(outside)
            with self.assertRaises(OSError) as refusal:
                entry.sign(private, private_fd, incoming_fd, output, output_fd, ("/unused",))
            self.assertEqual(refusal.exception.errno, errno.ELOOP)
            (output / entry.SIGNED).symlink_to(outside)
            with self.assertRaises(ValueError):
                entry.publish(outside, output, output_fd)
            self.assertEqual(outside.read_bytes(), b"not a staging slot")
            self.assertEqual(sorted(path.name for path in private.iterdir()), [entry.KEY])


if __name__ == "__main__":
    unittest.main()
