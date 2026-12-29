import base64
from contextlib import ExitStack
import errno
import io
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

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

    def test_broker_delivers_only_by_pipe_to_the_fixed_receiver(self):
        with tempfile.TemporaryDirectory(dir=self.root) as scratch:
            folder = Path(scratch)
            key = folder / entry.KEY
            child = folder / "probe"
            child.write_text(f'''#!/usr/bin/python3 -IB
import os, stat, sys
from pathlib import Path
sys.path.insert(0, {str(HERE)!r})
import entry
assert sys.argv[1:] == ["-n", "-u", "miko-android-signer", "-g", "miko-android-signer", "--", "/usr/local/libexec/miko-android-signing/receive"]
assert "MIKO_ANDROID_SIGNING_KEY" not in os.environ and "MIKO_PROBE_ONLY" not in os.environ
assert stat.S_ISFIFO(os.fstat(0).st_mode)
# The stand-in binds the receiver to a scratch directory without switching accounts.
private = Path({str(folder)!r})
with entry.directory(private) as fd:
    entry.receive(private, fd, sys.stdin.buffer.read(entry.BUNDLE_LIMIT + 1))
print("probe output must not leave the broker")
print("probe errors must not leave the broker", file=sys.stderr)
''')
            child.chmod(0o700)
            broker = folder / "broker"
            subprocess.run(["cc", "-Wall", "-Wextra", "-Werror", "-O2", "-static",
                            f'-DMIKO_SUDO="{child}"', "-o", broker, HERE / "broker.c"], check=True)
            env = {"MIKO_ANDROID_SIGNING_KEY": self.bundle.decode(), "MIKO_PROBE_ONLY": "omit"}
            forbidden = (([broker, "/tmp/key.json"], env), ([broker], {}),
                         ([broker], {**env, "GITHUB_ACTIONS": "true"}))
            for command, supplied in forbidden:
                refused = subprocess.run(command, env=supplied, stdin=subprocess.DEVNULL, capture_output=True)
                self.assertEqual(refused.returncode, 1)
                self.assertEqual(refused.stderr, b"The Android signing credential was not accepted.\n")
                self.assertFalse(key.exists())
            run = subprocess.run([broker], env=env, stdin=subprocess.DEVNULL, capture_output=True, check=True)
            self.assertEqual((run.stdout, run.stderr), (b"", b""))
            self.assertEqual(key.read_bytes(), self.bundle)
            self.assertEqual(key.stat().st_mode & 0o777, 0o600)
            replacement, _ = disposable_bundle(folder)
            self.assertNotEqual(replacement, self.bundle)
            env["MIKO_ANDROID_SIGNING_KEY"] = replacement.decode()
            refused = subprocess.run([broker], env=env, stdin=subprocess.DEVNULL, capture_output=True)
            self.assertEqual(refused.returncode, 1)
            self.assertEqual(refused.stderr, b"The Android signing credential was not accepted.\n")
            self.assertEqual(key.read_bytes(), self.bundle)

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

    def test_fixed_slots_reject_linked_oversize_and_writable_files(self):
        for name in ("hard link", "oversize file", "world-writable file", "named pipe"):
            with self.subTest(name=name), tempfile.TemporaryDirectory(dir=self.root) as scratch:
                folder = Path(scratch)
                apk = folder / entry.UNSIGNED
                if name == "named pipe":
                    os.mkfifo(apk, 0o600)
                else:
                    apk.touch(mode=0o600)
                    if name == "hard link":
                        os.link(apk, folder / "other.apk")
                    elif name == "oversize file":
                        with apk.open("r+b") as file:
                            file.truncate(entry.APK_LIMIT + 1)
                    elif name == "world-writable file":
                        apk.chmod(0o606)
                with entry.directory(folder) as incoming:
                    with self.assertRaisesRegex(ValueError, "file metadata"):
                        with entry.regular(incoming, entry.UNSIGNED, entry.APK_LIMIT):
                            pass

    def test_kept_bundle_requires_the_signer_owner_and_a_private_mode(self):
        with tempfile.TemporaryDirectory(dir=self.root) as scratch:
            folder = Path(scratch)
            with entry.directory(folder) as private:
                entry.receive(folder, private, self.bundle)
                with entry.regular(private, entry.KEY, entry.BUNDLE_LIMIT, owner=os.geteuid()) as source:
                    self.assertEqual(source.read(), self.bundle)
                with self.assertRaisesRegex(ValueError, "file metadata"):
                    with entry.regular(private, entry.KEY, entry.BUNDLE_LIMIT, owner=os.geteuid() + 1):
                        pass
                (folder / entry.KEY).chmod(0o640)
                with self.assertRaisesRegex(ValueError, "file metadata"):
                    with entry.regular(private, entry.KEY, entry.BUNDLE_LIMIT, owner=os.geteuid()):
                        pass

    def test_receive_checks_directory_metadata_arguments_and_pipe(self):
        with tempfile.TemporaryDirectory(dir=self.root) as scratch, ExitStack() as stack:
            folder = Path(scratch)
            folder.chmod(0o755)
            private = folder / "private"
            private.mkdir(mode=0o700)
            root_inode = folder.stat().st_ino
            fstat = os.fstat
            root_owner = 0

            def stat_with_admin_owner(fd):
                info = fstat(fd)
                if info.st_ino == root_inode and info.st_dev == folder.stat().st_dev:
                    # Stand in for a root-owned staging parent without changing real account ownership.
                    return SimpleNamespace(st_uid=root_owner, st_gid=0, st_mode=info.st_mode)
                return info

            read_fd, write_fd = os.pipe()
            read = stack.enter_context(os.fdopen(read_fd, "rb"))
            with os.fdopen(write_fd, "wb") as writer:
                writer.write(self.bundle)
            pipe = io.TextIOWrapper(read)
            file_stdin = stack.enter_context(tempfile.TemporaryFile(dir=folder))
            file_stdin.write(self.bundle)
            file_stdin.seek(0)
            regular_stdin = io.TextIOWrapper(file_stdin)
            identity = SimpleNamespace(pw_uid=os.geteuid(), pw_gid=os.getegid())
            stack.enter_context(patch.object(entry, "ROOT", folder))
            stack.enter_context(patch.object(entry.pwd, "getpwnam", return_value=identity))
            stack.enter_context(patch.object(entry.os, "fstat", side_effect=stat_with_admin_owner))
            stack.enter_context(patch.object(entry.resource, "setrlimit"))
            stack.enter_context(patch.object(entry.os, "umask"))
            for label, owner, mode, argv, stdin, diagnostic in (
                ("owner", 1, 0o755, ["receive"], pipe, "directory metadata"),
                ("mode", 0, 0o775, ["receive"], pipe, "directory metadata"),
                ("argument", 0, 0o755, ["receive", "key.json"], pipe, "operator boundary"),
                ("not a pipe", 0, 0o755, ["receive"], regular_stdin, "credential needs a pipe"),
            ):
                with self.subTest(label=label):
                    root_owner = owner
                    folder.chmod(mode)
                    with patch.object(sys, "argv", argv), patch.object(sys, "stdin", stdin):
                        with self.assertRaisesRegex(ValueError, diagnostic):
                            entry.perform("receive")
                    self.assertFalse((private / entry.KEY).exists())
            with patch.object(sys, "argv", ["receive"]), patch.object(sys, "stdin", pipe):
                entry.perform("receive")
            self.assertEqual((private / entry.KEY).read_bytes(), self.bundle)


if __name__ == "__main__":
    unittest.main()
