A controlling window reads a first mate’s Mac permission question with `miko:devices:mac-prompt` and stops only the waiting command with `miko:devices:stop-command`, by task and live token.
`miko:devices:screen-sharing` opens Screen Sharing only in a paired window on another Mac, using its first mate’s address.
A first mate asks only a window listing this change for `miko:devices:browser-files`, over `miko:view:ask`: the window chooses files, returns one piece at a time and releases the pick.
No path crosses the connection.
`miko:auth:missing-clients` and `miko:auth:install-client` check or install Claude Code or the Codex CLI on the first mate’s computer or another computer that runs work.
Only a work computer listing this change receives the corresponding `miko:sign-ins:missing-clients` and `miko:sign-ins:install-client` orders.
Older windows keep their existing controls; a newer window on an older home offers neither permission nor install controls.
