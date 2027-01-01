# Building and proving the fork’s APK

**Repo rule.**
The Play workflow is reserved for the upstream repository.
The fork never supplies a Play upload key.
After `go-back` proves the previous release can read the restored saved record, `fork-release.yml` builds an unsigned, non-debuggable R8 release APK on a hosted runner and starts the Android checks.
`androidVersionCode` makes the Android version increase with the fork release version (`0.8.19-alpha.9001` is 8019001).
The workflow checks native 16 KB alignment and exercises an in-place update on an emulator.
The update job signs the unsigned release bytes and the version-1 debug test app with the same disposable certificate.
It then joins the test home, installs the release APK over the first and checks that Home and Tasks still open without joining again.
Dry-run bundles contain only the disposable-signed APK and cannot be published.
After the Android checks and update pass in a dry run, the release operator uses the dedicated offline signer on its unsigned artifact (`infra/android-signing/README.md`).
The build from `main` accepts the result only when its certificate and ZIP payload match the expected release certificate and its own checked unsigned APK.
The release workflow verifies the unsigned input digest, the signed output's package, version, certificate and non-debuggable flag, and that the unsigned build kept its R8 mapping.
Assembly verifies the signed APK digest, then lists `miko-crew-<version>-android.apk` in the manifest and `SHA256SUMS`, outside the downloads archive.
The home mirror verifies both before replacing the served file.

## Release runners

The direct Linux jobs of `fork-release.yml` are `resolve`, `notes`, `go-back`, `android`, `android-update`, `android-sign`, `assemble` and `publish`.
Each runs on hosted Ubuntu.
The workflow calls `linux-packages.yml` with `hosted: true`.
It calls `windows.yml` with the same input unless `WINDOWS_CLEAN_RUNNER` is set, and only that variable enables `windows-update`.

## Hosted preflight

For a no-secret hosted preflight, manually dispatch `android.yml` with `hosted_preflight` on.
It verifies boot, installation and the installed app's Google Play services status before running the push journey against its local stand-in.
The hosted runner does not join the tailnet or reach the real relay; only a phone on that network can prove real FCM delivery, withdrawal and notification after a relay restart.

On the fork's non-default branches,
a manual `hosted_preflight` request that gives the exact reviewed commit in `unsigned_proof_head` also runs `:app:assembleRelease` for proof build codes 2 and 3 inside the hosted build job.
The run keeps `android-unsigned-phone-proof` for three days with `unsigned.apk`, `mapping.txt` and `unsigned.apk.sha256` in each code's directory.
It checks package, code and native alignment before uploading and publishes no release or signed APK.
