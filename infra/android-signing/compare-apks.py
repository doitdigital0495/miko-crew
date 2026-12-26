"""Require the verified, v2+ signed APK to contain this build's exact ZIP payload."""

import hashlib
import sys
import zipfile


def entries(apk):
    files = apk.infolist()
    if len(files) != len({item.filename for item in files}):
        raise ValueError("An APK contains duplicate ZIP members")
    return {item.filename: item for item in files}


def same_payload(unsigned, signed):
    with zipfile.ZipFile(unsigned) as expected, zipfile.ZipFile(signed) as actual:
        left, right = entries(expected), entries(actual)
        if left.keys() != right.keys():
            return False
        for name, item in left.items():
            other = right[name]
            if item.file_size != other.file_size or item.compress_type != other.compress_type:
                return False
            with expected.open(item) as a, actual.open(other) as b:
                if hashlib.file_digest(a, "sha256").digest() != hashlib.file_digest(b, "sha256").digest():
                    return False
        return True


if __name__ == "__main__":
    if not same_payload(*sys.argv[1:]):
        sys.exit("The signed APK does not contain this build's unsigned payload.")
    print("The signed APK contains this build's unsigned payload.")
