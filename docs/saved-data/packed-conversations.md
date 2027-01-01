# Packed conversations

A closed task's saved conversation,
`crewmates/<taskId>/sessions/<name>.jsonl`,
or `work/tasks/<taskId>/sessions/<name>.jsonl` on a computer that runs work,
may be kept packed beside its own name as `<name>.jsonl.zst` (`src/core/storage/packedSession.ts`).
When it is packed, and what unpacks it, is `docs/task-retention.md`, "A closed task's conversations".
Past a size, output is taken out of the oldest ones ("The limit on packed conversations").

## The file

It is an ordinary zstd file, so `zstd -d <name>.jsonl.zst` gives the conversation back without the app.
The conversation is cut into frames of 4 MB, each packed on its own with a checksum,
and the file ends in the standard seek table of zstd's seekable format,
which zstd itself skips.
A reader that wants one part unpacks only the frames holding it.
A damaged frame or table is an error, never a shorter conversation.
The packed file keeps the conversation's mode and time of last change.

## Names

Saved rows, resume tokens and screens keep the conversation's own name, `<name>.jsonl`, whichever form is on the disk.
Every reader opens a conversation through `packedSession.ts` (`openKept`,
`keptStat`,
`readKept` and their asynchronous forms),
which takes the plain file first and the packed one when it is not there.
Sizes and byte positions are always the conversation's own.
A listing of a sessions folder goes through `conversationNames`.
A reader that opens `<name>.jsonl` itself shows a packed conversation as missing.
A task's record, which agents read, names the file as it stands on the disk (`TaskArchive.sessions`).
One on a computer that runs work it names by the conversation's own name, as the home does not know its form there: when that path is missing, the file is beside it with `.zst` added.

Both forms stand side by side only after a stop between two steps, or when a copy came for a conversation already packed.
The next pack or unpack keeps the one that holds the other whole.
Two that differ both stay, and readers take the plain one.

## Slimmed conversations

`slimmed.json` beside the conversations is `{ "files": { "<name>.jsonl": <bytes on disk> } }`.
Its being there says output was removed from this task's conversations, and `files` names those that still stand as slimming left them.
A slimmed conversation is the same format as before, so an older version reads it and ignores the marker.

## Older versions

A version from before packing would show a packed conversation as missing, and would start a reopened task without it.
So the first start of a version that packs moves the marker in `saved-data-format.json` from revision 1 to 2,
and an older version refuses the folder (`docs/saved-data-compatibility.md`,
"Non-database formats").

Going back (`docs/saved-data/before-update-copy.md`) puts the record and its marker back and leaves conversations as they are.
One packed since then stays packed, and the version gone back to does not show it.
Nothing is lost: `zstd -d --rm` in that task's `sessions/` folder restores it, and so does updating again.

A computer that runs work has no such marker, as its work folder is not the saved record.
Put back to a version from before packing,
it copies a packed conversation home as a file of its own,
`<name>.jsonl.zst`,
beside the home's `<name>.jsonl`,
and a later stay of that task there starts without the conversation.
The same `zstd -d --rm` restores it there.
