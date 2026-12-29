Adds several sign-ins on one code host: each `miko:forges` sign-in row carries its own `key`, the host's name for its first account and `<host>+<id>` for each further one, and `user`, the host's permanent number for the account.
The requests that name a host (`miko:forges:sign-in`, `miko:forges:sign-out`, `miko:forges:commit-identity`, `miko:forges:projects` and `miko:forges:projects-listed`) also take a row's key in its place, up to 300 characters.
A project carries `forgeAccount`, the permanent number of the account it uses, once its host holds two accounts.
`miko:repos:setup`'s clone and adopt requests take `accountChoice`, the account the person chose, which decides only when more than one account could serve the project; `miko:repos:configure`'s `forgeAccount` sent with an address on another host plays the same part.
A view that does not list this change gets each host's first account's row alone, without `key` and `user`, as before.
A computer that runs work reports its own sign-ins' rows in `miko:sign-ins:list` with the same `key` and `user`, and `miko:sign-ins:forge`, `miko:sign-ins:commit-identity` and `miko:sign-ins:forge-out` take a row's key in place of its host.
`miko:working-copy:prepare` and `miko:working-copy:move-in` name the project's `account`, and that computer's git sends the project's requests with its own sign-in to that account alone.
A computer that runs work and does not list this change is sent no account, and is not given a task whose project records one: the task waits for that computer's update.
