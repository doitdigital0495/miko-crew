#!/usr/bin/env bash
set -euo pipefail

# The feed already serves another port. Never alter its handler or enable Funnel.
status=$(tailscale serve status --json)
if jq -e '(.AllowFunnel // {}) | to_entries | any(.key | endswith(":8443"))' <<< "$status" >/dev/null; then
  printf '%s\n' 'Refusing to use port 8443 while it has a Funnel entry.' >&2
  exit 1
fi
existing=$(jq -c '[ (.Web // {}) | to_entries[] | select(.key | endswith(":8443")) | .value.Handlers ]' <<< "$status")
if [[ $existing == '[{"/":{"Proxy":"http://127.0.0.1:48112"}}]' ]]; then exit 0; fi
if [[ $existing != '[]' ]] || jq -e '(.TCP // {}) | has("8443")' <<< "$status" >/dev/null; then
  printf '%s\n' 'Refusing to replace another Tailscale listener on port 8443.' >&2
  exit 1
fi
tailscale serve --bg --https=8443 http://127.0.0.1:48112
