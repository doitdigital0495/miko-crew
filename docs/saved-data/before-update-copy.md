# The copy before an update, and going back

An update that changes how the record is saved first keeps a copy of it, and `<app> go-back` puts that copy back so the previous version opens it again.
One way of copying serves an installed update, a run from source and going back (`copyFiles` and `keepRecordCopy`, `src/core/storage/recordCopy.ts`);
anything else that moves saved data copies through it too, never with a copier of its own.

## The copy

After the start's own check of the saved formats, and before anything opens the record, `keepRecordBeforeUpdate` compares what the record has had with what this version writes.
When a migration of either database or a format revision is due,
it keeps `before-update/` inside the data folder:
`firstmate.db`,
`knowledge/knowledge.db`,
`saved-data-format.json`,
and `copy.json`,
which names the versions before and after,
and each file's size and SHA-256.
A version that changes nothing there keeps no copy and leaves an older one as it is.

- **Whole or not at all.**
  The copy is made in `before-update.partial/`, each file checked against its source and on the disk, and takes its name in one rename.
  A start that ends partway leaves the older copy and the record as they were, and the next start copies again.
- **Before every change.**
  A copy that fails ends the start with the record closed:
  the window's page or the run's output says why,
  and a disk without room says how much it needs and has (`RecordCopyError`,
  `recordCopyRefusal`).
  A run ends with 1, so a service starts it again once there is room.
- **An update that began and never finished.**
  Each migration commits by itself, so a start can end between two.
  `update-finished` beside the copy says a start got all the way through; without it, a record already past the copy keeps the copy it has, since a half-updated record is one no version opens.
- **Started twice.**
  The start holds the folder's single-instance lock through the copy, so a second start ends as it does beside any open Miko Crew.
- **Room and time.**
  A disk that clones shares the copy's blocks, and the copy then takes no room until the record changes.
  Any other disk needs the record's size and a margin free,
  256 MB or a twentieth of the size,
  whichever is more (`marginFor`),
  and keeps one copy;
  replacing an older one takes the room of both for a moment.
  The start step is "Keeping a copy of your saved work", and its time follows the record's size.

## Going back

`<app> go-back` says from when the copy is and what going back leaves out, and changes nothing; `<app> go-back yes` puts it back (`src/main/goBack/`, `src/core/storage/recordGoBack.ts`).
It is a command of the newer version, so it runs before the previous version is installed again.
It holds the folder's lock, so it refuses while Miko Crew runs there, and answers with no screen.

1. It copies `before-update/` to `going-back/` and checks each file against `copy.json`; a damaged copy changes nothing.
2. It sets the newer record aside whole in `after-update-<time>/`.
3. It moves the copy's files into place, the main database last, so the previous version refuses the folder until everything is back.
   One that ends partway is finished by running the command again, or by the newer version's next start before it opens anything.

It needs the same free room as the copy.

What going back leaves out is everything saved after the update: tasks, cards, messages, settings kept in the record and knowledge.
They stay in `after-update-<time>/`, which nothing deletes and no version merges back.
Only the record goes back; the folder's other files, such as working copies, sessions, sign-ins and pictures, stay as the newer version left them.
Work sent elsewhere meanwhile, such as a merged pull request, stays done, and the older record does not know of it.

Opening the newer version again before the previous one is installed updates the record again, with a new copy first.

## Rehearsing a release's way back

A release that changes how the record is saved is rehearsed on a throwaway profile, once from each version people have installed, before its draft is published.
Every folder below is a scratch one, never a live data folder, and `HOME` is scratch too, since an app start also writes there.
`<old>` and `<new>` are the two versions' programs, started as files, never installed.

1. Make scratch folders for `HOME`, the `XDG_*` folders, `TMPDIR` and the profile, and start every program below with them and `--user-data-dir=<profile>`, which goes before the command's words.
2. Start `<old> run`, wait for "Miko Crew is running here", and stop it with Ctrl-C.
   Fill the profile with invented work, start and stop `<old> run` once more, and keep a second copy of the profile elsewhere to compare with.
3. Start `<new> run`.
   Its output has a `[start] saved-data-copy` line; stop it with Ctrl-C.
   `before-update/copy.json` names both versions and `before-update/update-finished` exists.
4. Start `<old> run`.
   It must refuse, say a newer version opened the saved work, and end with 65.
5. Run `<new> go-back`, which changes nothing, then `<new> go-back yes`.
6. Compare every table of both databases and `saved-data-format.json` with the copy from step 2: they must be the same.
7. Start `<old> run` again: it must open, with the invented work in it.

Both halves are needed.
Installing the previous version alone ends at step 4's refusal, and restoring the copy alone leaves the newer version to update it again.

`node scripts/prove-go-back.ts --previous <release tag>` does the same with the two versions' sources,
and the fork release workflow runs it for the version a release would go back to (`docs/alpha.md`,
"Fork releases").
It counts a raised database version, knowledge version or `PERSISTED_FORMAT_REVISION` as a change of saved data,
and the previous source must refuse a record whose database or format is newer.
It never starts the packaged programs, so it does not replace the steps above.

## Tests

`src/core/storage/recordCopy.test.ts` covers the copy and the way back:
no room,
a disk that fills,
a copy cut off,
an update that ended between two migrations,
a damaged copy and a going back interrupted at each step.
`src/main/goBack/command.test.ts` covers the command's answers, and `tests/e2e/go-back-command.spec.ts` updates and goes back with the built app and no screen.
