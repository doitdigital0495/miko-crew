#!/bin/bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
umask 022

source_dir=/usr/local/src/miko-android-signing
bridge=$source_dir/infra/android-signing/bridge
programs=/usr/local/libexec/miko-android-signing
slots=/var/lib/miko-android-signing
rule=/etc/sudoers.d/miko-android-signing
pending=/etc/sudoers.d/.miko-android-signing.new
signer=miko-android-signer
operator=agent
runner=gerisdartsapp-runner

die() { printf '%s\n' "$1" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die 'Run only as the administrator on the Linux signing host.'
[[ $# -ge 1 && $# -le 2 && $1 =~ ^[0-9a-f]{40}$ ]] || die 'Pass the full reviewed commit, optionally followed by --verify.'
[[ $(realpath -- "$(dirname -- "$0")") == "$bridge" ]] || die 'Use the dedicated root-owned checkout.'
for path in /usr/local/src "$source_dir" "$source_dir/.git" "$source_dir/infra" "$source_dir/infra/android-signing" "$bridge"; do
  [[ ! -L $path && $(stat -c '%u:%a' -- "$path") == 0:755 ]] || die "Unsafe checkout path: $path"
done
[[ $(git -C "$source_dir" rev-parse HEAD) == "$1" ]] || die 'The checkout is not the reviewed commit.'
git -C "$source_dir" diff --quiet HEAD -- infra/android-signing/bridge || die 'The reviewed bridge has local edits.'
exec 9< "$source_dir"
flock -n 9 || die 'Another signer setup or removal is running.'

check_policy() {
  /usr/sbin/visudo -c
  namei -l -- "$programs"/{miko-android-key-broker,receive,sign,entry.py,apksigner.jar} /usr/bin/java /usr/share/java/apksig.jar
  stat -c '%U:%G %a %n' -- "$slots"/{,private,in,out}
  /usr/bin/sudo -ll -U "$operator"
  /usr/bin/sudo -n -l -U "$operator" -u "$signer" -g "$signer" -- "$programs/receive"
  /usr/bin/sudo -n -l -U "$operator" -u "$signer" -g "$signer" -- "$programs/sign"
  # A policy listing can include a separate password-gated admin grant. Probe without a cached password.
  local probe refused
  local -a argv
  for probe in extra-argument unrelated-command; do
    if [[ $probe == extra-argument ]]; then
      argv=("$programs/sign" /tmp/other.apk)
    else
      argv=(/usr/bin/true)
    fi
    if refused=$(/usr/sbin/runuser -u "$operator" -- /usr/bin/sudo -n -k -u "$signer" -g "$signer" -- "${argv[@]}" 2>&1); then
      die "Noninteractive sudo allowed: $probe"
    fi
    case $refused in
      'sudo: a password is required'|"Sorry, user $operator is not allowed to execute "*)
        printf 'Noninteractive sudo denied: %s\n' "$probe" ;;
      *) die "Cannot prove noninteractive denial: $probe" ;;
    esac
  done
  if /usr/bin/sudo -n -l -U "$runner" -u "$signer" -g "$signer" -- "$programs/receive" ||
    /usr/bin/sudo -n -l -U "$runner" -u "$signer" -g "$signer" -- "$programs/sign"; then
    die 'The runner has signer access.'
  fi
}

if [[ $# -eq 2 ]]; then
  [[ $2 == --verify ]] || die 'Unknown operation.'
  check_policy
  exit
fi

. /etc/os-release
[[ $ID == ubuntu && $VERSION_ID == 24.04 ]] || die 'This installer expects Ubuntu 24.04.'
operator_group=$(id -gn "$operator")
runner_groups=$(id -Gn "$runner")
[[ $operator_group == "$operator" && " $runner_groups " != *" $operator_group "* ]] || die 'The runner must not share the operator group.'
if getent passwd "$signer" >/dev/null || getent group "$signer" >/dev/null; then
  die 'The signer user or group already exists.'
fi
for path in "$programs" "$slots" "$rule" "$pending" "$source_dir/started" "$source_dir/added-packages"; do
  [[ ! -e $path && ! -L $path ]] || die "Signer setup already left $path; remove it before trying again."
done
/usr/sbin/visudo -c
/usr/sbin/visudo -c -f "$bridge/sudoers"

packages=()
for package in gcc libc6-dev default-jre-headless apksigner; do
  if [[ $(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null || true) != installed ]]; then
    packages+=("$package")
  fi
done
: > "$source_dir/added-packages"
if ((${#packages[@]})); then
  apt-get -s --no-upgrade --no-install-recommends install "${packages[@]}" > "$source_dir/package-plan"
  # Avoid changing any existing package; removal takes back only what this setup installed.
  if grep -Eq '^Remv |^Inst [^ ]+ \[' "$source_dir/package-plan"; then
    die 'The prerequisites would replace or remove existing packages; review the package plan first.'
  fi
  awk '$1 == "Inst" { print $2 }' "$source_dir/package-plan" | sort -u > "$source_dir/added-packages"
  apt-get --no-upgrade --no-install-recommends install "${packages[@]}"
fi
touch "$source_dir/started"

apk_signer_jar=/usr/share/java/apksigner.jar
/usr/bin/gcc -O2 -Wall -Wextra -Werror -static -o "$source_dir/miko-android-key-broker" "$bridge/broker.c"
useradd --system --user-group --no-create-home --home-dir "$slots/private" --shell /usr/sbin/nologin "$signer"
install -d -o root -g root -m 0755 "$programs" "$slots"
install -d -o root -g "$operator_group" -m 2775 "$slots/in"
install -d -o "$signer" -g "$operator_group" -m 2750 "$slots/out"
install -d -o "$signer" -g "$signer" -m 0700 "$slots/private"
install -o root -g root -m 0755 "$source_dir/miko-android-key-broker" "$bridge/receive" "$bridge/sign" "$programs/"
install -o root -g root -m 0644 "$bridge/entry.py" "$programs/entry.py"
install -o root -g root -m 0644 "$apk_signer_jar" "$programs/apksigner.jar"
/usr/sbin/runuser -u "$signer" -- /usr/bin/env -i PATH=/usr/bin:/bin /usr/bin/java -jar "$programs/apksigner.jar" version

# A failed effective-policy check must not leave the new rule active.
trap 'rm -f -- "$pending" "$rule"' EXIT
trap 'exit 1' HUP INT TERM
install -o root -g root -m 0440 "$bridge/sudoers" "$pending"
/usr/sbin/visudo -c -O -P -f "$pending"
mv -T -- "$pending" "$rule"
check_policy
trap - EXIT HUP INT TERM
