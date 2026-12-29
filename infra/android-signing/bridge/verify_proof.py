"""Verify a private phone-proof APK against its held unsigned build and public certificate."""

import argparse
import hashlib
from pathlib import Path
import re
import subprocess
import sys


def verify(java, unsigned, signed, unsigned_sha256, certificate_sha256):
    with unsigned.open("rb") as apk:
        if hashlib.file_digest(apk, "sha256").hexdigest() != unsigned_sha256:
            raise ValueError("The unsigned APK differs from the held proof input.")
    result = subprocess.run([*java, "verify", "--verbose", "--print-certs", signed], check=True,
                            stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=120)
    lines = result.stdout.splitlines()
    fingerprints = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]{64})$", result.stdout, re.M)
    if ("Verifies" not in lines or "Number of signers: 1" not in lines or
            fingerprints != [certificate_sha256] or
            not any(re.fullmatch(r"Verified using v[23] scheme \(.+\): true", line) for line in lines)):
        raise ValueError("The APK needs a verified v2 or v3 signature from the expected single signer.")
    compare = Path(__file__).resolve().parents[1] / "compare-apks.py"
    subprocess.run([sys.executable, compare, unsigned, signed], check=True, stdin=subprocess.DEVNULL, timeout=120)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("java", type=Path)
    parser.add_argument("apksigner", type=Path)
    parser.add_argument("unsigned", type=Path)
    parser.add_argument("signed", type=Path)
    parser.add_argument("unsigned_sha256")
    parser.add_argument("certificate_sha256")
    args = parser.parse_args()
    try:
        verify((args.java, "-jar", args.apksigner), args.unsigned, args.signed,
               args.unsigned_sha256, args.certificate_sha256)
    except ValueError as error:
        sys.exit(str(error))
    except (OSError, subprocess.SubprocessError):
        sys.exit("The signed APK could not be verified against the held proof input.")
    print("The held APK has the expected single signing certificate and unchanged payload.")


if __name__ == "__main__":
    main()
