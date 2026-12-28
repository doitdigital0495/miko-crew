import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  type CopyOneFile,
  changeDue,
  keepRecordCopy,
  type RecordVersions,
  recordVersions,
} from "./recordCopy";

/**
 * The copy of the saved record a run from source keeps before it first opens
 * the person's own data folder (docs/saved-data-compatibility.md, "A run from
 * source"). `pnpm dev` opens the folder the installed app keeps, and newer
 * source may migrate the record past what the installed app opens; the copy
 * is what to go back to. It is kept before the first run from source, and
 * again, replacing it, before any run whose build would change how the
 * record is saved (`formatChangeDue`), so the copy is always the record as it
 * stood just before the newest such change.
 */
export const SOURCE_RUN_COPY_DIR = "before-source-run";

/**
 * Whether this build would change how the record in `dataDir` is saved
 * when it opens it: a database migration the record has not had - in the
 * saved record or the knowledge collection - or no format marker yet. A
 * database this build cannot read is not due: the compatibility guard and
 * the knowledge collection refuse it and never migrate it, so the kept copy
 * stays the last good one.
 */
export function formatChangeDue(dataDir: string): boolean {
  return due(dataDir, recordVersions(dataDir));
}

function due(dataDir: string, now: RecordVersions | null): boolean {
  if (!existsSync(join(dataDir, "saved-data-format.json"))) return true;
  return now !== null && changeDue(now);
}

/**
 * Keeps the copy, before anything opens the record, and answers where it
 * is; null, keeping nothing, when the folder holds no record yet, or a copy
 * is kept and this build changes nothing in how the record is saved.
 */
export async function keepRecordBeforeSourceRun(
  dataDir: string,
  copy?: CopyOneFile,
): Promise<string | null> {
  // No record yet, as on a fresh computer or a view of another home: there
  // is nothing to go back to, and the first record this folder gets is kept
  // by the run that first finds it.
  const now = recordVersions(dataDir);
  if (!now) return null;
  if (existsSync(join(dataDir, SOURCE_RUN_COPY_DIR)) && !due(dataDir, now)) return null;
  return keepRecordCopy(dataDir, SOURCE_RUN_COPY_DIR, now, {
    app: "source",
    ...(copy ? { copy } : {}),
  });
}
