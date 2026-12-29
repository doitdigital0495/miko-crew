# Android release signing

Keep the release key in Secrets and on the dedicated Linux signing account, never in the release workflow or on a runner account.
The signed APK and the public certificate fingerprint are the only outputs the release workflow needs.
A `dry-run` uses a disposable key for its emulator update and never creates a release draft.

## Set up the isolated signer

The administrator provisions the exact files and account in [the signer bridge](bridge/README.md) before any key moves.
Use a separately reviewed installation and prove the policy with a disposable key first.
The release key bundle is JSON with the base64 PKCS #12 store (`pkcs12`, alias `release`) and its printable ASCII `password`.
Keep the bundle in Secrets as `MIKO_ANDROID_SIGNING_KEY`; the reviewed broker is the only recipient for that value.
Do not put the value in a command, repository, workflow, chat, shell assignment, or ordinary file transfer.
The signer refuses another intake over an existing bundle so updates cannot silently switch certificates.

Record the public certificate SHA-256 as the `MIKO_ANDROID_SIGNER_SHA256` repository variable, without colons and in lowercase.
Never reuse the repository's public debug certificate.
Restrict Firebase to the release package and certificate before installing a release APK.

## Prepare private phone proof before merge

Use the fork's manual Android preflight with the exact branch version (`docs/testing.md`, "The Android check on request").
It keeps two unsigned APKs with codes 2 and 3, their mapping files and SHA-256 checksums in `android-unsigned-phone-proof`, without writing a release or touching the signing key.
Build codes 2 and 3 are below the fork's published builds, so the first published app can update either proof build when signed with the same private certificate.
Use these files for the private phone proof only; `fork-release.yml` rebuilds from main for publication.

The [one-time release-key intake](bridge/README.md#one-time-release-key-intake) ends with the protected receipt and does not sign either proof APK.
Before a separately approved signing operation, identify the two unsigned APKs by their held build hashes and package and version metadata.
During signing, stage one reviewed input at a time and keep each verified result in its own private proof directory before using the fixed output slot again.
Before keeping a result, run the checker with the reviewed input and public certificate digests, not values extracted from the signed APK:

```sh
python3 infra/android-signing/bridge/verify_proof.py /usr/bin/java /usr/local/libexec/miko-android-signing/apksigner.jar UNSIGNED_APK SIGNED_APK EXPECTED_UNSIGNED_SHA256 EXPECTED_CERTIFICATE_SHA256
```

This checker uses the installed signer JAR to require one verified v2 or v3 signature from the pinned certificate and compares every ZIP payload member to the held input.
If the check fails, keep the output private and stop without retrying intake or replacing the key.
Serving either APK to a phone is a separate step.

## Prepare a release

1. Run `fork-release.yml` in `dry-run` from the exact source to be released, with the intended version.
   After Android checks and the emulator update pass, fetch its `android-release-unsigned` artifact and verify its recorded SHA-256.
2. Stage that one `unsigned.apk` in `/var/lib/miko-android-signing/in/unsigned.apk` as the authorized operator, with read access for the signer (for example mode `0644`).
   Run `/usr/bin/sudo -n -u miko-android-signer -g miko-android-signer -- /usr/local/libexec/miko-android-signing/sign`.
   It signs the fixed input and verifies the result before placing it at `/var/lib/miko-android-signing/out/signed.apk`.
   Recheck the public certificate and exact payload before taking the output; an unsuccessful attempt can leave the previous output in place.
3. As the authorized release operator, stage the output as the single `miko-crew-<version>-android.apk` asset of a **draft** `android-input-<version>` release targeting the exact source commit.
   Never publish this staging draft.
   Dispatch `build` for the same source and version.
   The job verifies the certificate, package, version, alignment and ZIP payload against its checked unsigned build; any difference blocks the release draft.
   Delete the staging draft after the assembled release draft has been verified.

The `publish` mode still checks the assembly run and all its required jobs.
A staged APK alone does not publish a release or make the home feed move.
