import { fileSizeWords } from "@shared/attachments";
import * as m from "@shared/i18n/messages.generated";
import { MOVE_LOCK_MESSAGE, MOVE_LOCK_TITLE, moveLockHeld, moveLockPathFor } from "./moveLock";
import type { DataFolderPrivacy } from "./ownerOnly";
import { isProfileRetired, RETIRED_PROFILE_MESSAGE, RETIRED_PROFILE_TITLE } from "./retiredProfile";
import type { RecordCopyError } from "./savedDataCompatibility";

/**
 * What a refusal window says: a title, the reason, and what the captain can do
 * next. `offersReset` marks a refusal whose window also offers Reset
 * Miko Crew (docs/reset.md, "Where a reset can start"); a folder a move
 * retired or holds never does, since its work lives on elsewhere.
 * `forGood` marks a refusal no later start of this version lifts by itself,
 * so a run ends with the code its starter does not start again
 * (`RUN_REFUSED_EXIT`, src/main/runCommand.ts).
 */
export type DataRefusal = {
  title: string;
  message: string;
  next: string;
  offersReset?: true;
  forGood?: true;
};

export const UNSAFE_FOLDER_TITLE = "Miko Crew could not keep this folder private";
export const UNSAFE_FOLDER_MESSAGE =
  "Other accounts on this PC could read your saved work here, and Miko Crew could not change that. Nothing here has been changed.";
export const UNSAFE_FOLDER_NEXT =
  "Move the folder to a drive formatted for Windows (NTFS) that your account owns, then open Miko Crew again.";
export const UNCHECKED_FOLDER_TITLE = "Miko Crew could not check this folder";
export const UNCHECKED_FOLDER_MESSAGE =
  "Windows did not let Miko Crew check who can read your saved work here, so Miko Crew did not open it. Nothing here has been changed.";
export const UNCHECKED_FOLDER_NEXT =
  "Open Miko Crew again. If this keeps happening, ask whoever manages this PC whether Windows PowerShell is blocked: Miko Crew uses it for this check.";
export const UNFINISHED_FOLDER_TITLE = "Miko Crew could not finish keeping this folder private";
export const UNFINISHED_FOLDER_MESSAGE =
  "Miko Crew started making your saved work here readable by your account alone, but Windows stopped before every file was done. Miko Crew tries again each time it opens.";
export const UNFINISHED_FOLDER_NEXT =
  "Close any other program using files in this folder, then open Miko Crew again.";

/**
 * Why this data folder is not opened, or null when it is. A folder that moved
 * to Miko Crew is refused for good; one a move is working on right now is
 * refused until that move finishes; on Windows, a folder the app could not
 * make owner-only (`privacy`, ./ownerOnly.ts) is refused with words that say
 * whether Windows could not check it, could not finish, or the place is
 * unsafe. Nothing here writes the folder.
 */
export function dataFolderRefusal(
  dataRoot: string,
  privacy?: DataFolderPrivacy | null,
): DataRefusal | null {
  if (isProfileRetired(dataRoot)) {
    return {
      title: RETIRED_PROFILE_TITLE,
      message: RETIRED_PROFILE_MESSAGE,
      next: "You can close this window.",
      forGood: true,
    };
  }
  if (moveLockHeld(moveLockPathFor(dataRoot))) {
    return {
      title: MOVE_LOCK_TITLE,
      message: MOVE_LOCK_MESSAGE,
      next: "You can close this window.",
    };
  }
  const why = privacy?.refused?.why;
  if (why === "unread") {
    return {
      title: UNCHECKED_FOLDER_TITLE,
      message: UNCHECKED_FOLDER_MESSAGE,
      next: UNCHECKED_FOLDER_NEXT,
      offersReset: true,
    };
  }
  if (why === "unfinished") {
    return {
      title: UNFINISHED_FOLDER_TITLE,
      message: UNFINISHED_FOLDER_MESSAGE,
      next: UNFINISHED_FOLDER_NEXT,
      offersReset: true,
    };
  }
  if (why) {
    return {
      title: UNSAFE_FOLDER_TITLE,
      message: UNSAFE_FOLDER_MESSAGE,
      next: UNSAFE_FOLDER_NEXT,
      offersReset: true,
    };
  }
  return null;
}

/**
 * What a start says when it could not copy the record before changing it.
 * Not `forGood`: room made on the disk lets the same version's next start through.
 */
export function recordCopyRefusal(error: RecordCopyError): DataRefusal {
  if (error.reason === "room" && error.room)
    return {
      title: m.recordCopyNoRoomTitle(),
      message: m.recordCopyNoRoom({
        needed: fileSizeWords(error.room.needed),
        free: fileSizeWords(error.room.free),
      }),
      next: m.recordCopyNoRoomNext(),
    };
  return {
    title: m.recordCopyFailedTitle(),
    message: m.recordCopyFailed(),
    next: m.recordCopyFailedNext(),
  };
}
