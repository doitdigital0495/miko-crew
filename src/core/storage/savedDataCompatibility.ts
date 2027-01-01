import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Advance this boundary before any incompatible non-database format is written.
 * 2: a closed task's conversations may be packed (docs/saved-data/packed-conversations.md),
 * which a build of revision 1 would show as missing.
 */
export const PERSISTED_FORMAT_REVISION = 2;
/** The oldest revision this build opens; everything written since then reads as it stands. */
const OLDEST_FORMAT_REVISION = 1;
export const SAVED_DATA_REFUSAL_TITLE = "This version cannot open your saved work";
export const SAVED_DATA_REFUSAL_MESSAGE =
  "Your saved work was opened by a newer version of Infinitary. Keep or reinstall a compatible alpha version, or wait for a compatible stable version. Your saved work has not been changed.";

export class UnsupportedSavedDataError extends Error {
  readonly code = "unsupported-saved-data";
  constructor(readonly reason: "database" | "persisted-format") {
    super(SAVED_DATA_REFUSAL_MESSAGE);
    this.name = "UnsupportedSavedDataError";
  }
}

/**
 * The saved record could not be copied before a change to it, so nothing
 * opened or changed it. `room` is how many bytes the copy needs free and how
 * many are; `reason` "failed" is any other end.
 */
export class RecordCopyError extends Error {
  readonly code = "record-copy";
  constructor(
    readonly reason: "room" | "failed",
    readonly room?: { needed: number; free: number },
    cause?: unknown,
  ) {
    super(
      // i18n-exempt: an error's own text for the log; dataFolderRefusal.ts words what a person reads
      reason === "room"
        ? "no room to copy the saved record"
        : `the saved record could not be copied: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
    this.name = "RecordCopyError";
  }
}

/** Whether an error says the disk, or this account's share of it, is full. */
export function isNoRoom(error: unknown): boolean {
  const failed = error as { code?: unknown; fault?: { code?: unknown } } | null;
  // A private copy that could not be made keeps the system's code in its fault (`SavedDataCopyError`).
  const code = failed?.fault?.code ?? failed?.code;
  return code === "ENOSPC" || code === "EDQUOT" || code === "SQLITE_FULL";
}

const FORMAT_FILE = "saved-data-format.json";

/** Missing is the supported legacy format; malformed or unknown is never guessed. */
export function assertPersistedFormatsSupported(userDataDir: string): void {
  const path = join(userDataDir, FORMAT_FILE);
  if (!existsSync(path)) return;
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (
      typeof value !== "object" ||
      value === null ||
      Object.keys(value).sort().join(",") !== "revision,schemaVersion" ||
      !("schemaVersion" in value) ||
      value.schemaVersion !== 1 ||
      !("revision" in value) ||
      typeof value.revision !== "number" ||
      !Number.isInteger(value.revision) ||
      value.revision < OLDEST_FORMAT_REVISION ||
      value.revision > PERSISTED_FORMAT_REVISION
    ) {
      throw new Error("unsupported format");
    }
  } catch {
    throw new UnsupportedSavedDataError("persisted-format");
  }
}

function markedRevision(path: string): number {
  return (JSON.parse(readFileSync(path, "utf8")) as { revision: number }).revision;
}

/**
 * Only after compatibility succeeds and database initialization completes. A
 * supported older marker moves up, so a build that cannot read what this one
 * writes refuses the folder.
 */
export function recordPersistedFormat(userDataDir: string): void {
  const path = join(userDataDir, FORMAT_FILE);
  if (existsSync(path) && markedRevision(path) >= PERSISTED_FORMAT_REVISION) return;
  const pending = `${path}.tmp`;
  writeFileSync(
    pending,
    `${JSON.stringify({ schemaVersion: 1, revision: PERSISTED_FORMAT_REVISION })}\n`,
    { mode: 0o600 },
  );
  renameSync(pending, path);
}
