# Keys under the name before Miko Crew

0.8.19-alpha.9006 and older kept the Secrets, standby lock and Secret Approvals items, and a Windows PC's Windows Hello key,
under `Infinitary Secrets`, `Infinitary Standby Secrets` and `Infinitary Secret Approvals`.
Later builds read the `Miko Crew` name first and the old one second, and write to whichever holds the key (`docs/secrets.md`, "In the app").
0.8.19-alpha.9008 and 0.8.22-alpha.9009 read the new name alone: on an updated computer they show Secrets as unreadable,
and keys they made under the new name stay the ones later builds use.
No persisted format revision changes.
