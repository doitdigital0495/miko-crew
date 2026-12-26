# Offline signer boundary on Linux

The only Secrets recipient is `/usr/local/libexec/miko-android-signing/miko-android-key-broker`, with no arguments.
Call `infinitary-secrets-axi check --env '<JSON mapping MIKO_ANDROID_SIGNING_KEY to its kept reference>' -- /usr/local/libexec/miko-android-signing/miko-android-key-broker` before asking to inject that exact reference into the same command.
Use an exact approval, not a grant for other programs or for a project.
The protected launcher gives the bridge its input in one environment variable; that is the ingress supported by Secrets, not a variable supplied in the operator shell.
The static broker disables dumps, clears the original credential bytes and its environment, and crosses the account boundary over stdin, never through an argument, a child environment or a shell.
The one process-image ingress is not a guarantee against a privileged debugger or a compromised Secrets launcher.
The recipient requires a pipe; the exact sudo rule switches to the signer with no PTY or input I/O logging.
The signer uses apksigner's stdin password input, hides tool output and verifies the signed APK before placing it in the fixed output slot.

The `agent` account can stage unsigned bytes and intentionally request a signature from that slot; it cannot choose the command, input path, output path, key path or signing binary.
Only the signer and administrators can read its kept key.
The operator can read finished APKs; the separate GitHub runner account gets neither this rule nor access to the private directory.
The staging input is not secret.
The independent release workflow still verifies that the uploaded APK matches the checked unsigned build and release certificate.

## Administrator provisioning

Run this only after review, on the Linux signing host, starting in a root-owned checkout of the exact reviewed version and its `infra/android-signing/bridge` directory.
Verify that `agent` has its own primary group, that the signer user and staging paths do not already exist, and that no runner user belongs to the operator group or can become the signer.
Install distribution Python 3 and Java and a supported Android Build Tools `apksigner.jar` from trusted sources; their executable and library trees must be administrator-owned and not writable by operators or runners.
The Android Build Tools archive supplies `lib/apksigner.jar`; below, `APK_SIGNER_JAR` is its verified absolute path.
Do not use a file from a user-writable SDK as the live signer.

Build the broker from the reviewed source and check the proposed sudoers file without installing either:

```sh
cc -O2 -Wall -Wextra -Werror -static -o miko-android-key-broker broker.c
/usr/sbin/visudo -c -f sudoers
```

As administrator, provision only these paths and the non-login account:

```sh
operator_group=$(id -gn agent)
useradd --system --user-group --no-create-home --home-dir /var/lib/miko-android-signing/private --shell /usr/sbin/nologin miko-android-signer
install -d -o root -g root -m 0755 /usr/local/libexec/miko-android-signing /var/lib/miko-android-signing
install -d -o root -g "$operator_group" -m 2775 /var/lib/miko-android-signing/in
install -d -o miko-android-signer -g "$operator_group" -m 2750 /var/lib/miko-android-signing/out
install -d -o miko-android-signer -g miko-android-signer -m 0700 /var/lib/miko-android-signing/private
install -o root -g root -m 0755 miko-android-key-broker receive sign /usr/local/libexec/miko-android-signing/
install -o root -g root -m 0644 entry.py /usr/local/libexec/miko-android-signing/entry.py
install -o root -g root -m 0644 "$APK_SIGNER_JAR" /usr/local/libexec/miko-android-signing/apksigner.jar
install -o root -g root -m 0440 sudoers /etc/sudoers.d/.miko-android-signing.new
/usr/sbin/visudo -c -f /etc/sudoers.d/.miko-android-signing.new
mv -T /etc/sudoers.d/.miko-android-signing.new /etc/sudoers.d/miko-android-signing
/usr/sbin/visudo -c
```

## Policy proof that needs an administrator

Parsing the file as an ordinary account does not prove the installed policy, account permissions, or absence of wider allowances and input logging on the signing host.
Before handing over the real key, check the installed rules and fixed path ownership as administrator:

```sh
/usr/sbin/visudo -c
/usr/bin/sudo -ll -U agent
namei -l /usr/local/libexec/miko-android-signing/{miko-android-key-broker,receive,sign,entry.py,apksigner.jar}
stat -c '%U:%G %a %n' /var/lib/miko-android-signing/{,in,out,private}
/usr/bin/sudo -l -U agent -u miko-android-signer -g miko-android-signer -- /usr/local/libexec/miko-android-signing/receive
/usr/bin/sudo -l -U agent -u miko-android-signer -g miko-android-signer -- /usr/local/libexec/miko-android-signing/sign
! /usr/bin/sudo -l -U agent -u miko-android-signer -g miko-android-signer -- /usr/local/libexec/miko-android-signing/sign /tmp/other.apk
! /usr/bin/sudo -l -U agent -u miko-android-signer -g miko-android-signer -- /usr/bin/true
```

Run the same `sudo -l` check for `receive` with the actual runner account after `-U`; it must fail.
An operator with another administrative grant may be able to do more after separate authentication; this rule must add no such grant and must not coexist with a broader noninteractive grant that defeats the isolation.
As `agent`, exercise the installed broker once with a disposable bundle through Secrets, then stage a disposable unsigned APK and run the fixed signing command.
A successful intake proves the recipient received a pipe rather than a terminal; the full policy listing must also show input logging disabled for the two commands.
Review the command audit entries for the path and result only; do not dump input, process environments, or the kept bundle.
Before using the real key, the administrator removes the disposable bundle and both test APKs by their fixed names:

```sh
rm -- /var/lib/miko-android-signing/private/key.json /var/lib/miko-android-signing/in/unsigned.apk /var/lib/miko-android-signing/out/signed.apk
```

## Remove access and the account

Stop signing requests, confirm the production key is backed up in Secrets, and end any retained permission for the broker.
As administrator, remove the rule before the programs or account:

```sh
rm -- /etc/sudoers.d/miko-android-signing
/usr/sbin/visudo -c
rm -r -- /usr/local/libexec/miko-android-signing /var/lib/miko-android-signing
userdel miko-android-signer
```

The dedicated account has no home outside the named signing tree.
If the platform leaves its private group after `userdel`, remove that group with `groupdel miko-android-signer`; do not change the operator's group.
Removing these files is not secure erasure or revocation and does not change installed APKs.
A replacement signer must use the same release certificate to update those APKs.

## Disposable proof without installing the policy

Run `/usr/sbin/visudo -c -f infra/android-signing/bridge/sudoers` and `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s infra/android-signing/bridge -v` from the repository root.
The bridge test uses a stand-in at the sudo slot, not the live system's sudo configuration.
Use `python3 infra/android-signing/bridge/prove_apk.py AAPT ANDROID_FRAMEWORK JAVA APKSIGNER_JAR SCRATCH` with absolute paths to sign and verify two versions and compare the payloads using a newly generated disposable PKCS #12 store.
The ordinary-account run exercises the code paths against those scratch slots; it cannot prove the live privilege transition or journal policy.
