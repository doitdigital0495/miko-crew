import base64
from contextlib import contextmanager, ExitStack
import fcntl
import json
import os
from pathlib import Path
import pwd
import resource
import shutil
import stat
import subprocess
import sys
import tempfile

ROOT = Path("/var/lib/miko-android-signing")
JAR = Path("/usr/local/libexec/miko-android-signing/apksigner.jar")
SIGNER = "miko-android-signer"
OPERATOR = "agent"
BUNDLE_LIMIT = 65536
APK_LIMIT = 512 * 1024 * 1024
KEY = "key.json"
UNSIGNED = "unsigned.apk"
SIGNED = "signed.apk"


def bundle(raw):
    if len(raw) > BUNDLE_LIMIT:
        raise ValueError("credential size")
    parsed = json.loads(raw)
    if not isinstance(parsed, dict) or set(parsed) != {"pkcs12", "password"}:
        raise ValueError("credential fields")
    archive = parsed["pkcs12"]
    password = parsed["password"]
    if not isinstance(archive, str) or not isinstance(password, str):
        raise ValueError("credential types")
    # Android's stdin password reader uses the Java default charset and one password per line.
    if not password or len(password) > 1024 or not password.isascii() or not password.isprintable():
        raise ValueError("credential password")
    decoded = base64.b64decode(archive, validate=True)
    if not decoded:
        raise ValueError("credential archive")
    return decoded, password.encode("ascii")


@contextmanager
def directory(path):
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open("/", flags)
    try:
        for part in path.parts[1:]:
            child = os.open(part, flags, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


@contextmanager
def regular(fd, name, limit, *, owner=None):
    # Opening non-blocking lets fstat reject a FIFO without waiting for a writer.
    file_fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
    with os.fdopen(file_fd, "rb") as file:
        info = os.fstat(file.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > limit or
                info.st_mode & stat.S_IWOTH or
                (owner is not None and (info.st_uid != owner or info.st_mode & 0o077))):
            raise ValueError("file metadata")
        yield file


def receive(private, private_fd, raw):
    bundle(raw)
    with tempfile.NamedTemporaryFile(dir=private, prefix="receive-") as temp:
        temp.write(raw)
        temp.flush()
        os.fsync(temp.fileno())
        # An accidental second intake must not replace the identity that existing phones trust.
        os.link(Path(temp.name).name, KEY, src_dir_fd=private_fd, dst_dir_fd=private_fd, follow_symlinks=False)
    os.fsync(private_fd)


def publish(signed, output, output_fd):
    try:
        info = os.stat(SIGNED, dir_fd=output_fd, follow_symlinks=False)
    except FileNotFoundError:
        pass
    else:
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_uid != os.geteuid():
            raise ValueError("output metadata")
    with tempfile.NamedTemporaryFile(dir=output, prefix="signed-", delete=False) as pending:
        name = Path(pending.name).name
        try:
            with signed.open("rb") as apk:
                shutil.copyfileobj(apk, pending)
            os.fchmod(pending.fileno(), 0o640)
            pending.flush()
            os.fsync(pending.fileno())
            os.replace(name, SIGNED, src_dir_fd=output_fd, dst_dir_fd=output_fd)
            os.fsync(output_fd)
        finally:
            try:
                os.unlink(name, dir_fd=output_fd)
            except FileNotFoundError:
                pass


def sign(private, private_fd, input_fd, output, output_fd, java):
    with regular(private_fd, KEY, BUNDLE_LIMIT, owner=os.geteuid()) as source:
        pkcs12, password = bundle(source.read(BUNDLE_LIMIT + 1))
    with tempfile.TemporaryDirectory(dir=private, prefix="sign-") as temp:
        scratch = Path(temp)
        key, unsigned, signed = (scratch / name for name in ("release.p12", UNSIGNED, SIGNED))
        key.write_bytes(pkcs12)
        with regular(input_fd, UNSIGNED, APK_LIMIT) as source, unsigned.open("xb") as copy:
            remaining = APK_LIMIT
            while chunk := source.read(min(1024 * 1024, remaining + 1)):
                remaining -= len(chunk)
                if remaining < 0:
                    raise ValueError("APK size")
                copy.write(chunk)
        env = {"PATH": "/usr/bin:/bin", "HOME": str(scratch), "LANG": "C.UTF-8"}
        quiet = {"cwd": scratch, "env": env, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL,
                 "check": True, "timeout": 120}
        subprocess.run([*java, "sign", "--ks", str(key), "--ks-type", "PKCS12", "--ks-key-alias", "release",
                        "--ks-pass", "stdin", "--v1-signing-enabled", "false", "--v4-signing-enabled", "false",
                        "--out", str(signed), str(unsigned)], input=password + b"\n", **quiet)
        subprocess.run([*java, "verify", str(signed)], stdin=subprocess.DEVNULL, **quiet)
        publish(signed, output, output_fd)


def perform(operation):
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.umask(0o077)
    identity = pwd.getpwnam(SIGNER)
    group = pwd.getpwnam(OPERATOR).pw_gid
    if (len(sys.argv) != 1 or (os.geteuid(), os.getegid()) != (identity.pw_uid, identity.pw_gid)):
        raise ValueError("operator boundary")
    with ExitStack() as stack:
        def checked(path, expected):
            fd = stack.enter_context(directory(path))
            info = os.fstat(fd)
            if (info.st_uid, info.st_gid, stat.S_IMODE(info.st_mode)) != expected:
                raise ValueError("directory metadata")
            return fd

        checked(ROOT, (0, 0, 0o755))
        private = ROOT / "private"
        private_fd = checked(private, (identity.pw_uid, identity.pw_gid, 0o700))
        fcntl.flock(private_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        match operation:
            case "receive":
                if not stat.S_ISFIFO(os.fstat(sys.stdin.fileno()).st_mode):
                    raise ValueError("credential needs a pipe")
                receive(private, private_fd, sys.stdin.buffer.read(BUNDLE_LIMIT + 1))
            case "sign":
                input_fd = checked(ROOT / "in", (0, group, 0o2775))
                output = ROOT / "out"
                output_fd = checked(output, (identity.pw_uid, group, 0o2750))
                # Run Java and its code only from administrator-owned paths, never the incoming directory.
                sign(private, private_fd, input_fd, output, output_fd, ("/usr/bin/java", "-jar", str(JAR)))
            case _:
                raise ValueError("entry name")


def main(operation):
    try:
        perform(operation)
    except (OSError, ValueError, KeyError, RecursionError, subprocess.SubprocessError):
        sys.stderr.write("The Android signing operation did not complete.\n")
        sys.exit(1)
