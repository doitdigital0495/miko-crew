# Packed conversations on a computer that runs work

A computer that runs work packs the conversations of closed tasks in its own work folder, by the pass the home runs (`startPacking`, `docs/task-retention.md`, "A closed task's conversations").
The file is `docs/saved-data/packed-conversations.md`.

- A task counts as closed there an hour after its saved state (`state.json`) says so, dated by that file (`PlacedTasks.closed`).
  A close not yet written waits for the next pass.
- The home never learns that a file is packed.
  `miko:session:copy` answers the conversation's own name, size and bytes, `miko:session:delete-outside` names a changed one the same way, and a file a pack left half written is not sent.
- Opening the task again there in a later stay unpacks its conversations first, and so does a move of the task to or from that computer, which carries them by their own names.
- The home's `miko:computer:slim-conversations` names the closed tasks it slimmed, and this computer slims its copies of those closed here (`slimConversationsHere`).
  It answers at once and works on after.
  A home asks only a computer that lists `slim-conversations`.
- `miko:session:remove` waits until nothing is being packed in the task's folder.
- When that computer's work is handed over to a first mate of its own (`bringTaskFolders`),
  the service's conversation takes the place of the first mate's in either form,
  and the first mate's goes aside.
