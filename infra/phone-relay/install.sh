#!/usr/bin/env bash
set -euo pipefail

src=$(cd -- "$(dirname -- "$0")" && pwd)
app="$HOME/.local/share/miko-phone-relay"
unit="$HOME/.config/systemd/user"
node=$(command -v node)
"$node" -e 'if (Number(process.versions.node.split(".")[0]) < 24) process.exit(1)' || {
  printf '%s\n' 'The relay requires Node 24 or later.' >&2
  exit 1
}
test -r "$HOME/.config/miko-phone-relay/firebase.json" || {
  printf '%s\n' 'Install the Firebase credential through Secrets before starting the relay.' >&2
  exit 1
}
install -d -m 0700 "$app" "$unit"
install -m 0600 "$src/relay.mjs" "$src/fcm.mjs" "$src/main.mjs" "$app/"
ln -sfn -- "$node" "$app/node"
install -m 0644 "$src/miko-phone-relay.service" "$unit/miko-phone-relay.service"
systemctl --user daemon-reload
systemctl --user enable miko-phone-relay.service
systemctl --user restart miko-phone-relay.service
if [[ $(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null) != yes ]]; then
  printf '%s\n' 'Note: lingering is off. The relay can stop at logout and may not start at boot.' >&2
fi
