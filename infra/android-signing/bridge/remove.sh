#!/bin/bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C

source_dir=/usr/local/src/miko-android-signing
bridge=$source_dir/infra/android-signing/bridge
programs=/usr/local/libexec/miko-android-signing
slots=/var/lib/miko-android-signing
signer=miko-android-signer

die() { printf '%s\n' "$1" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die 'Run only as the administrator on the Linux signing host.'
[[ $# -eq 1 && $1 =~ ^[0-9a-f]{40}$ ]] || die 'Pass the full reviewed commit.'
[[ $(realpath -- "$(dirname -- "$0")") == "$bridge" ]] || die 'Use the dedicated root-owned checkout.'
for path in /usr/local/src "$source_dir" "$source_dir/.git" "$source_dir/infra" "$source_dir/infra/android-signing" "$bridge"; do
  [[ ! -L $path && $(stat -c '%u:%a' -- "$path") == 0:755 ]] || die "Unsafe checkout path: $path"
done
[[ $(git -C "$source_dir" rev-parse HEAD) == "$1" ]] || die 'The checkout is not the reviewed commit.'
git -C "$source_dir" diff --quiet HEAD -- infra/android-signing/bridge || die 'The reviewed bridge has local edits.'
exec 9< "$source_dir"
flock -n 9 || die 'Another signer setup or removal is running.'

if [[ -f $source_dir/started ]]; then
  rm -f -- /etc/sudoers.d/{miko-android-signing,.miko-android-signing.new}
  /usr/sbin/visudo -c
  account=$(getent passwd "$signer" || true)
  if [[ -n $account ]]; then
    [[ $account == *":$slots/private:/usr/sbin/nologin" ]] || die 'The signer account no longer matches setup.'
    if pgrep -u "$signer" >/dev/null; then
      die 'A signing process is still running. Signer access is already removed.'
    else
      [[ $? -eq 1 ]] || die 'Cannot check for signing processes.'
    fi
  fi
  rm -rf --one-file-system -- "$programs" "$slots"
  if [[ -n $account ]]; then
    userdel "$signer"
  fi
  if getent group "$signer" >/dev/null; then
    groupdel "$signer"
  fi
fi

if [[ -s $source_dir/added-packages ]]; then
  installed=()
  while IFS= read -r package; do
    [[ $package =~ ^[a-z0-9][a-z0-9+.-]*(:[a-z0-9-]+)?$ ]] || die 'Invalid package in the setup manifest.'
    if [[ $(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null || true) == installed ]]; then
      installed+=("$package")
    fi
  done < "$source_dir/added-packages"
  if ((${#installed[@]})); then
    apt-get -s remove "${installed[@]}" > "$source_dir/removal-plan"
    if grep -q '^Inst ' "$source_dir/removal-plan"; then
      die 'Removing the setup packages would install another package. Signer access is already removed.'
    fi
    while IFS= read -r package; do
      grep -Fxq -- "$package" "$source_dir/added-packages" ||
        die "Removing the setup packages would affect $package. Signer access is already removed."
    done < <(awk '$1 == "Remv" { print $2 }' "$source_dir/removal-plan")
    apt-get remove "${installed[@]}"
  fi
fi

# The checkout also holds the build and the package manifest; keep it if a step above fails.
cd /
rm -rf --one-file-system -- "$source_dir"
