# Offline signer boundary on Linux

The only Secrets recipient is `/usr/local/libexec/miko-android-signing/miko-android-key-broker`, with no arguments.
Call `infinitary-secrets-axi check --env '<JSON mapping MIKO_ANDROID_SIGNING_KEY to its kept reference>' -- /usr/local/libexec/miko-android-signing/miko-android-key-broker` before asking to inject that exact reference into the same command.
Use an exact approval, not a grant for other programs or for a project.
The protected launcher gives the bridge its input in one environment variable; that is the ingress supported by Secrets, not a variable supplied in the operator shell.
The static broker disables dumps, clears the original credential bytes and its environment, and crosses the account boundary over stdin, never through an argument, a child environment or a shell.
Before the broker disables dumps and clears its starting environment, another process running as `agent` may be able to read the bundle.
Keep unrelated `agent` workloads idle during each intake and use the exact Secrets recipient, not a shell.
The bridge does not protect against a privileged debugger or a compromised Secrets launcher.
The recipient requires a pipe; the exact sudo rule switches to the signer with no PTY or input I/O logging.
The signer uses apksigner's stdin password input, hides tool output and verifies the signed APK before placing it in the fixed output slot.

The `agent` account can stage unsigned bytes and intentionally request a signature from that slot; it cannot choose the command, input path, output path, key path or signing binary.
Only the signer and administrators can read its kept key.
The operator can read finished APKs; the separate GitHub runner account gets neither this rule nor access to the private directory.
The staging input is not secret.
The independent release workflow still verifies that the uploaded APK matches the checked unsigned build and release certificate.

## Administrator provisioning

Run only after review and administrator approval for the exact published fork commit.
The commands below assume Windows PowerShell, an active tailnet connection and administrator access on the Ubuntu 24.04 signing host.
Use the full approved commit wherever `REVIEWED_COMMIT` appears.

1. From PowerShell, connect to the signing host:

   ```powershell
   ssh agent@infinitary-vm.tail1dbb2d.ts.net
   ```

2. In that SSH session, check out the exact fork commit into a new root-owned directory:

   ```sh
   sudo -H /bin/bash -ec '[[ $1 =~ ^[0-9a-f]{40}$ ]]; umask 022; dest=/usr/local/src/miko-android-signing; [[ ! -e $dest && ! -L $dest ]]; work=$(mktemp -d /usr/local/src/.miko-android-signing.XXXXXXXX); cleanup() { rm -rf -- "$work"; }; trap cleanup EXIT; chmod 0755 "$work"; git init -q "$work"; git -C "$work" fetch --depth=1 --no-tags https://github.com/doitdigital0495/miko-crew.git "$1"; test "$(git -C "$work" rev-parse FETCH_HEAD)" = "$1"; git -C "$work" checkout --detach "$1"; mv -nT -- "$work" "$dest"; test ! -d "$work"' -- REVIEWED_COMMIT
   ```

3. Install from that checkout:

   ```sh
   sudo -H /bin/bash /usr/local/src/miko-android-signing/infra/android-signing/bridge/install.sh REVIEWED_COMMIT
   ```

The installer checks the dedicated account names and fixed paths, the operator and runner groups, and the proposed rule before it makes changes.
It uses Ubuntu's configured repositories for missing GCC, C headers, Java and apksigner packages; review the package transaction at the apt prompt.
The installer refuses a transaction that would upgrade or remove installed packages and records which new packages the setup adds.
It copies Ubuntu's `/usr/share/java/apksigner.jar` only, not a JAR from a user-writable SDK.
It builds the static broker in the root-owned checkout, verifies the copied JAR under the signer account and puts the syntax-checked rule in place last.
If the effective policy checks fail, it removes the new rule before it exits.
Run removal if the setup stops partway through and leaves files or packages behind.

## Policy proof that needs an administrator

Parsing the file as an ordinary account does not prove the installed policy, account permissions, or absence of wider allowances and input logging on the signing host.
Run the installer in read-only verification mode from the same SSH session before any intake:

```sh
sudo -H /bin/bash /usr/local/src/miko-android-signing/infra/android-signing/bridge/install.sh REVIEWED_COMMIT --verify
```

The verification prints the whole `agent` sudo policy and file ownership, then checks the two allowed entry points and refuses extra arguments, unrelated executables and the dedicated GitHub runner's access.
The administrator checks that the program paths and Java files are root-owned and not group- or world-writable, and that only the signer account has access to the private slot.
An operator with another administrative grant may be able to do more after separate authentication; this rule must add no such grant and must not coexist with a broader noninteractive grant that defeats the isolation.
As `agent`, exercise the installed broker once with a disposable bundle through Secrets, then stage a disposable unsigned APK and run the fixed signing command.
A successful intake proves the recipient received a pipe rather than a terminal; the full policy listing must also show input logging disabled for the two commands.
Review the command audit entries for the path and result only; do not dump input, process environments, or the kept bundle.
Before using the real key, the administrator removes the disposable bundle and both test APKs by their fixed names:

```sh
sudo /usr/bin/rm -- /var/lib/miko-android-signing/private/key.json /var/lib/miko-android-signing/in/unsigned.apk /var/lib/miko-android-signing/out/signed.apk
```

## One-time release-key intake

Do not change the installed bridge for this step.
Before requesting intake, bind the reviewed installation, the exact Secrets reference and version, and the expected public certificate SHA-256 from the backed-up identity in the approval record.
Confirm the disposable key was removed, the readable staging directories are empty, and there is no previous intake for this release identity.
An empty input and output directory is not proof that the private slot is empty; if the cleanup or intake outcome is unclear, stop and reconcile it without reading the kept bundle.

1. Run the exact read-only recipient check, substituting the kept reference for `REVIEWED_REFERENCE`:

   ```sh
   infinitary-secrets-axi check --env '{"MIKO_ANDROID_SIGNING_KEY":"REVIEWED_REFERENCE"}' -- /usr/local/libexec/miko-android-signing/miko-android-key-broker
   ```

2. After independent review and scoped approval, arrange a quiet window with the approver present, no unrelated work under the operator account, and no restart.
   Recheck the installed recipient and staging slots before opening Secrets.
   Keep the quiet window through the receipt or cancellation.
3. Open one native Secrets request using the same mapping and the unique reviewed intent in place of `REVIEWED_INTENT`:

   ```sh
   infinitary-secrets-axi inject --env '{"MIKO_ANDROID_SIGNING_KEY":"REVIEWED_REFERENCE"}' --reason 'Keep the backed-up Android release key in the isolated signer' --id REVIEWED_INTENT -- /usr/local/libexec/miko-android-signing/miko-android-key-broker
   ```

4. After the approver confirms in Secrets, record the terminal receipt and release the quiet window.
   Success establishes intake, not the signing certificate of any APK.
   For a failure or unknown outcome, check the exact request status and readable staging slots, then escalate; do not retry, remove or replace the kept identity.

No value enters the operator shell.
Intake does not stage an APK, request a signature, attach a file, or publish a release.

## Remove access and the account

Stop signing requests, confirm the production key is backed up in Secrets, and end any retained permission for the broker.
From PowerShell reconnect to the same host if the setup session is closed:

```powershell
ssh agent@infinitary-vm.tail1dbb2d.ts.net
```

In that SSH session, use the same reviewed checkout to remove the rule, the signer programs and slots, then the signer account and group:

```sh
sudo -H /bin/bash /usr/local/src/miko-android-signing/infra/android-signing/bridge/remove.sh REVIEWED_COMMIT
```

The removal script refuses to remove packages that setup did not add and leaves the checkout and package manifest if package removal cannot safely proceed.
After a successful removal it also deletes the root-owned checkout and the built broker stored there.
Removing these files is not secure erasure or revocation and does not change installed APKs.
A replacement signer must use the same release certificate to update those APKs.

## Disposable proof without installing the policy

Run `/usr/sbin/visudo -c -f infra/android-signing/bridge/sudoers` and `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s infra/android-signing/bridge -v` from the repository root.
The bridge test uses a stand-in at the sudo slot that passes the broker's pipe to the receiver in a scratch directory, without changing the live system's sudo configuration.
It checks that a second disposable identity cannot replace the first.
Use `python3 infra/android-signing/bridge/prove_apk.py AAPT ANDROID_FRAMEWORK JAVA APKSIGNER_JAR SCRATCH` with absolute paths to sign and verify two versions and compare the payloads using a newly generated disposable PKCS #12 store.
The rehearsal also checks that the verifier rejects another certificate, another pinned input hash, and a signed APK with a different payload.
The ordinary-account run exercises the code paths against those scratch slots; it cannot prove the live privilege transition or journal policy.
