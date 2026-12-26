Adds the orders `miko:sign-ins:rename`, `miko:sign-ins:set-enabled` and `miko:sign-ins:pin`, which rename, pause or resume, and prefer one of a computer that runs work's own accounts, saved only on that computer.
Adds the order `miko:sign-ins:read-allowance`, which has that computer read its accounts' allowance now.
Adds an optional last element to `miko:accounts:rename`, `miko:accounts:set-enabled`, `miko:accounts:pin`, `miko:accounts:remove` and `miko:forges:sign-out`, the computer that runs work whose account or sign-in it is.
Adds an optional `accountSettings` field to each computer of `miko:devices:sign-ins`, saying it takes the new orders.
A computer without the change is never sent the new orders: the home shows its items dim, saying to update Miko Crew there, and a refresh only asks it for its sign-ins again.
A home without the change never says `accountSettings`, so a view sends it no computer.
