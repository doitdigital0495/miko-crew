Adds an optional second argument to `miko:work:tailscale` and `miko:view:tailscale`, `{ privateNetwork }`, saying whether the computer holds a private-network address of its own, as the Tailscale app gives it, and an optional `privateNetwork: true` on each `miko:devices:tailscale:devices` entry.
A computer sends the second argument only to a home that lists this change, since an older home reads the argument list strictly.
An older view ignores `privateNetwork` on the entries, and Settings -> Devices there does not count that computer on Tailscale through the Tailscale app.
