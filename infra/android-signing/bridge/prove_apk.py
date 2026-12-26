"""Exercise the fixed staging protocol with two package versions and a disposable certificate."""

import argparse
from contextlib import ExitStack
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile

import entry
from test_bridge import disposable_bundle


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("aapt", "framework", "java", "apksigner", "scratch"):
        parser.add_argument(flag, type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    java = (str(args.java), "-jar", str(args.apksigner))
    with tempfile.TemporaryDirectory(dir=args.scratch) as root, ExitStack() as stack:
        folder = Path(root)
        private, incoming, output = (folder / name for name in ("private", "in", "out"))
        for path in (private, incoming, output):
            path.mkdir()
        private_fd, incoming_fd, output_fd = (stack.enter_context(entry.directory(path))
                                              for path in (private, incoming, output))
        bundle, certificate = disposable_bundle(folder)
        entry.receive(private, private_fd, bundle)
        certificate_bytes = subprocess.check_output(["openssl", "x509", "-in", certificate, "-outform", "DER"])
        fingerprint = hashlib.sha256(certificate_bytes).hexdigest()
        for version in (1, 2):
            manifest = folder / "AndroidManifest.xml"
            manifest.write_text(f'''<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.mikocrew.signingproof" android:versionCode="{version}" android:versionName="{version}.0">
    <uses-sdk android:minSdkVersion="29" android:targetSdkVersion="29"/>
    <application android:hasCode="false"/>
</manifest>''')
            unsigned, signed = incoming / entry.UNSIGNED, output / entry.SIGNED
            subprocess.run([args.aapt, "package", "-f", "-M", manifest, "-I", args.framework, "-F", unsigned],
                           check=True)
            entry.sign(private, private_fd, incoming_fd, output, output_fd, java)
            certs = subprocess.check_output([*java, "verify", "--print-certs", signed], text=True)
            if f"Signer #1 certificate SHA-256 digest: {fingerprint}" not in certs:
                raise SystemExit("The APK does not have the disposable certificate made for this run.")
            package = subprocess.check_output([args.aapt, "dump", "badging", signed], text=True)
            if f"name='com.mikocrew.signingproof' versionCode='{version}'" not in package:
                raise SystemExit("The signed APK does not carry the staged package version.")
            subprocess.run(["python3", str(Path(__file__).resolve().parents[1] / "compare-apks.py"),
                            unsigned, signed], check=True)
            print(f"Version {version}: signature, package and unchanged payload verified.", flush=True)
        print("Both APKs have the same disposable certificate; no account or sudoers rule was used.", flush=True)


if __name__ == "__main__":
    main()
