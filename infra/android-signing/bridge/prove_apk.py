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
from verify_proof import verify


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

        def fingerprint_of(path):
            der = subprocess.check_output(["openssl", "x509", "-in", path, "-outform", "DER"])
            return hashlib.sha256(der).hexdigest()

        fingerprint = fingerprint_of(certificate)
        other = folder / "other"
        other.mkdir()
        _, other_certificate = disposable_bundle(other)
        wrong_fingerprint = fingerprint_of(other_certificate)
        previous = folder / "previous.apk"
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
            digest = hashlib.sha256(unsigned.read_bytes()).hexdigest()
            verify(java, unsigned, signed, digest, fingerprint)
            package = subprocess.check_output([args.aapt, "dump", "badging", signed], text=True)
            if f"name='com.mikocrew.signingproof' versionCode='{version}'" not in package:
                raise SystemExit("The signed APK does not carry the staged package version.")
            if version == 1:
                try:
                    verify(java, unsigned, signed, digest, wrong_fingerprint)
                except ValueError as error:
                    if "expected single signer" not in str(error):
                        raise
                    print("Refused a verified APK when the other disposable certificate was expected.")
                else:
                    raise SystemExit("The verifier accepted the wrong certificate.")
                previous.write_bytes(unsigned.read_bytes())
            else:
                try:
                    verify(java, unsigned, signed, hashlib.sha256(previous.read_bytes()).hexdigest(), fingerprint)
                except ValueError as error:
                    if "differs from the held proof input" not in str(error):
                        raise
                    print("Refused an unsigned proof input whose pinned hash belongs to the previous version.")
                else:
                    raise SystemExit("The verifier accepted the wrong unsigned input hash.")
                try:
                    verify(java, previous, signed, hashlib.sha256(previous.read_bytes()).hexdigest(), fingerprint)
                except subprocess.CalledProcessError:
                    print("Refused the signed APK when its ZIP payload differed from the pinned input.")
                else:
                    raise SystemExit("The verifier accepted the wrong unsigned payload.")
            print(f"Version {version}: signature, package and unchanged payload verified.", flush=True)
        print("Both APKs have the same disposable certificate; no account or sudoers rule was used.", flush=True)


if __name__ == "__main__":
    main()
