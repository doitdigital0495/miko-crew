# A folder on a computer that runs work can be added as a project

The new file orders `miko:files:folder`, `miko:files:bundle` and `miko:files:find` read a folder there, bundle its every branch and tag with the files git does not ignore that differ from its checkout, and find folders by name, writing nothing into the folder.
The bundle is read and let go as a set-aside copy, with `miko:files:read` and `miko:files:release`.
`miko:repos:setup` and `project-setup` take the optional `computer` on an adopt: the device id of the computer that runs work the folder is on, and the home copies it into the projects folder.
A home sends these orders only to a computer that lists this change, and refuses a folder on an older one in words that say to update Miko Crew there.
A window sends `computer` only to a home that lists this change.
