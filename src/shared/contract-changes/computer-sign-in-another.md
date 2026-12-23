Adds optional `another: true` to the `miko:sign-ins:start` order: a computer that runs work signs its account in with another account of its provider's, which for Antigravity runs the program's own Google sign-in there at once into that account's own folder instead of using the sign-in that folder already holds.
A home lists it once `miko:accounts:sign-in` with `{ another: true, deviceId }` carries the request to that computer.
A computer without the change is never sent `another`: the home refuses in words before sending `miko:sign-ins:start`, asking to update Miko Crew on that computer first.
A view whose home does not list the change refuses the request in words, asking to update Miko Crew on the home, rather than starting a sign-in that would use the sign-in already there.
