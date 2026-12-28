import { link, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
  type CopyOneFile,
  changeDue,
  copyFiles,
  exists,
  FORMAT_MARKER,
  fileKey,
  folderToDisk,
  manifestPath,
  RECORD_DATABASES,
  RECORD_FILES,
  type RecordCopy,
  readRecordCopy,
  recordVersions,
  sha256,
  UPDATE_COPY_DIR,
} from "./recordCopy";

/**
 * Puts back the copy an installed update kept (docs/saved-data/before-update-copy.md,
 * "Going back"), while the newer version is still installed: a version from
 * before this file has no such command.
 *
 * The copy's files are made ready beside the record, the newer record is set
 * aside, and `ready.json` then says the change may be made. Before that file
 * nothing has changed; after it every step can be done again, so whatever
 * ends it part way is finished by the next `goBack` or the next start. The
 * live database is only ever replaced by a rename, never missing: a version
 * that finds no record starts an empty one.
 */

const STAGED_DIR = "going-back";
const READY_FILE = "ready.json";
/** Begins the name of the folder that keeps the newer record. */
export const NEWER_RECORD_PREFIX = "after-update-";

const readySchema = z.strictObject({
  schemaVersion: z.literal(1),
  files: z.array(z.string()),
  newer: z.string(),
  madeAt: z.string().datetime(),
});

export type GoBackPlan =
  /** No whole copy from before an update is kept. */
  | { kind: "none" }
  /** The record is not past the copy, so work done since would be left out for nothing. */
  | { kind: "already" }
  | { kind: "ready"; copy: RecordCopy };

export type WentBack =
  | { kind: "done"; madeAt: string; newer: string }
  | { kind: "none" | "already" | "damaged" };

export type GoBackOptions = {
  now?: () => Date;
  copy?: CopyOneFile;
  free?: (dir: string) => number;
  /** Runs before each step that changes the record, where a test ends the work. */
  step?: (file: string) => void;
};

export async function goBackPlan(dataDir: string): Promise<GoBackPlan> {
  const copy = await readRecordCopy(join(dataDir, UPDATE_COPY_DIR));
  if (!copy) return { kind: "none" };
  const now = await recordVersions(dataDir);
  // A record that is gone or cannot be read is a reason to put the copy back.
  if (now && !changeDue(copy.from, now)) return { kind: "already" };
  return { kind: "ready", copy };
}

async function readReady(dataDir: string): Promise<z.infer<typeof readySchema> | null> {
  try {
    return readySchema.parse(
      JSON.parse(await readFile(join(dataDir, STAGED_DIR, READY_FILE), "utf8")),
    );
  } catch {
    return null;
  }
}

/** Keeps the newer record under its own name: another name for the same files where the disk has them, a copy elsewhere. */
async function setAside(dataDir: string, name: string, options: GoBackOptions): Promise<void> {
  const partial = join(dataDir, `${name}.partial`);
  await mkdir(partial, { recursive: true, mode: 0o700 });
  for (const file of RECORD_FILES) {
    const from = join(dataDir, file);
    if (!(await exists(from))) continue;
    await mkdir(dirname(join(partial, file)), { recursive: true, mode: 0o700 });
    try {
      await link(from, join(partial, file));
    } catch {
      await copyFiles(dataDir, partial, [file], options);
    }
  }
  await folderToDisk(partial);
  await rename(partial, join(dataDir, name));
}

/**
 * Finishes a going back that ended part way, and clears one that ended before
 * it changed anything. Answers what it finished, or null when there was nothing.
 */
export async function finishGoBack(
  dataDir: string,
  step: (file: string) => void = () => {},
): Promise<{ madeAt: string; newer: string } | null> {
  const staged = join(dataDir, STAGED_DIR);
  if (!(await exists(staged))) return null;
  const ready = await readReady(dataDir);
  if (!ready) {
    await rm(staged, { recursive: true, force: true });
    return null;
  }
  // The main database last: until it is back, the previous version still refuses
  // the record, so it never writes to one that is half put back.
  for (const file of [FORMAT_MARKER, ...RECORD_DATABASES.toReversed()]) {
    const back = await exists(join(staged, file));
    if (!back && ready.files.includes(manifestPath(file))) continue;
    const live = join(dataDir, file);
    step(file);
    // The newer database's log must never be read into the older database.
    await rm(`${live}-wal`, { force: true });
    await rm(`${live}-shm`, { force: true });
    if (back) await rename(join(staged, file), live);
    else await rm(live, { force: true });
    if (await exists(dirname(live))) await folderToDisk(dirname(live));
  }
  await rm(staged, { recursive: true, force: true });
  return { madeAt: ready.madeAt, newer: join(dataDir, ready.newer) };
}

/** Puts the kept copy back as the record. The caller holds the folder's lock. */
export async function goBack(dataDir: string, options: GoBackOptions = {}): Promise<WentBack> {
  const finished = await finishGoBack(dataDir, options.step);
  if (finished) return { kind: "done", ...finished };
  const plan = await goBackPlan(dataDir);
  if (plan.kind !== "ready") return plan;
  const { copy } = plan;
  const staged = join(dataDir, STAGED_DIR);
  const files = copy.files.flatMap(({ path }) => fileKey(path) ?? []);
  const stamp = (options.now?.() ?? new Date()).toISOString().replace(/\D/g, "").slice(0, 14);
  const newer = `${NEWER_RECORD_PREFIX}${stamp}`;
  try {
    await copyFiles(join(dataDir, UPDATE_COPY_DIR), staged, files, options);
    for (const { path, sha256: expected } of copy.files) {
      const file = join(staged, fileKey(path) ?? path);
      if (!(await exists(file)) || (await sha256(file)) !== expected) {
        await rm(staged, { recursive: true, force: true });
        return { kind: "damaged" };
      }
    }
    await setAside(dataDir, newer, options);
    const ready = join(staged, READY_FILE);
    await writeFile(
      `${ready}.tmp`,
      `${JSON.stringify({
        schemaVersion: 1,
        files: copy.files.map(({ path }) => path),
        newer,
        madeAt: copy.madeAt,
      })}\n`,
      { mode: 0o600, flush: true },
    );
    await rename(`${ready}.tmp`, ready);
    await folderToDisk(staged);
    await folderToDisk(dataDir);
  } catch (error) {
    // Nothing has changed yet, so what was made ready only takes room.
    for (const left of [staged, join(dataDir, `${newer}.partial`), join(dataDir, newer)])
      await rm(left, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  await finishGoBack(dataDir, options.step);
  return { kind: "done", madeAt: copy.madeAt, newer: join(dataDir, newer) };
}
