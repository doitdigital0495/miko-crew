import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { copyFile, mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import Database from "better-sqlite3";
import { z } from "zod";
import { freeBytes, marginFor } from "../folderMove/room";
import { hostPlatform } from "../platform";
import { cloneEntry } from "../workspace/macFiles";
import { appliedMigrations, DATABASE_VERSION } from "./db";
import { KNOWLEDGE_DB_FILE, KNOWLEDGE_SCHEMA_VERSION } from "./knowledgeStore";
import { isNoRoom, PERSISTED_FORMAT_REVISION, RecordCopyError } from "./savedDataCompatibility";
import { SavedDataCopyError } from "./temporaryFolder";

/**
 * The copy of the saved record kept before something changes how it is saved
 * (docs/saved-data/before-update-copy.md). One way of copying serves an
 * installed update (`keepRecordBeforeUpdate`), a run from source
 * (./sourceRunCopy.ts) and going back (./recordGoBack.ts).
 */

/** Where an installed update's copy sits, inside the data folder. */
export const UPDATE_COPY_DIR = "before-update";
/** Where a run from source keeps its own (./sourceRunCopy.ts). */
export const SOURCE_RUN_COPY_DIR = "before-source-run";

/** Names what the copy holds; written last, so a folder without it is no copy. */
export const COPY_MANIFEST = "copy.json";
/** Beside the manifest once a start on the newer version got all the way through. */
const UPDATE_FINISHED = "update-finished";

/** The databases whose formats a newer build may move forward. Each has a write-ahead log beside it. */
export const RECORD_DATABASES = ["firstmate.db", join("knowledge", KNOWLEDGE_DB_FILE)] as const;
export const FORMAT_MARKER = "saved-data-format.json";

/** Every file that holds the record while the app is closed. */
export const RECORD_FILES = [
  ...RECORD_DATABASES.flatMap((database) => [database, `${database}-wal`]),
  FORMAT_MARKER,
] as const;

const versionsSchema = z.strictObject({
  database: z.number().int().nonnegative(),
  /** Null while the folder holds no knowledge collection. */
  knowledge: z.number().int().nonnegative().nullable(),
  format: z.number().int().positive(),
});
/** How many migrations each database has had, and the revision of the other formats. */
export type RecordVersions = z.infer<typeof versionsSchema>;

const manifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  madeAt: z.string().datetime(),
  /** The app version that made the copy, before it changed the record. */
  madeBy: z.string(),
  from: versionsSchema,
  to: versionsSchema,
  files: z
    .array(
      z.strictObject({
        path: z.string().refine((path) => fileKey(path) !== undefined),
        size: z.number().int().nonnegative(),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .min(1),
});
export type RecordCopy = z.infer<typeof manifestSchema>;

/** A manifest always writes `/`, whatever the system. */
export function manifestPath(file: string): string {
  return file.replaceAll("\\", "/");
}

/** The record file a manifest's path names. */
export function fileKey(path: string): string | undefined {
  return [...RECORD_DATABASES, FORMAT_MARKER].find((file) => manifestPath(file) === path);
}

export const NEWEST_VERSIONS: RecordVersions = {
  database: DATABASE_VERSION,
  knowledge: KNOWLEDGE_SCHEMA_VERSION,
  format: PERSISTED_FORMAT_REVISION,
};

/** The record is large and a start has a window to paint, so no file call here waits on the main thread. */
export async function exists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null)) !== null;
}

async function formatRevision(dataDir: string): Promise<number> {
  try {
    const marker = JSON.parse(await readFile(join(dataDir, FORMAT_MARKER), "utf8")) as {
      revision?: unknown;
    };
    return Number.isInteger(marker.revision) ? (marker.revision as number) : 1;
  } catch {
    // A missing marker is the first format; an unreadable one was refused before this.
    return 1;
  }
}

/**
 * How many migrations a database has had; null when it is absent or its data
 * cannot be read. Throws when this computer could not make the copy the check
 * reads, which says nothing of the data.
 */
async function migrationsHad(path: string): Promise<number | null> {
  if (!(await exists(path))) return null;
  try {
    return appliedMigrations(path).size;
  } catch (error) {
    if (isNoRoom(error)) throw noRoom(dirname(path), await sizeOf(path));
    // Not read is not "nothing due": the record would be migrated with no copy kept.
    if (error instanceof SavedDataCopyError) throw error;
    return null;
  }
}

/** What the record in `dataDir` has had; null when it holds no record yet. */
export async function recordVersions(
  dataDir: string,
  databaseHad?: number | null,
): Promise<RecordVersions | null> {
  const database =
    databaseHad === undefined
      ? await migrationsHad(join(dataDir, RECORD_DATABASES[0]))
      : databaseHad;
  if (!database) return null;
  return {
    database,
    knowledge: await migrationsHad(join(dataDir, RECORD_DATABASES[1])),
    format: await formatRevision(dataDir),
  };
}

/** Whether a record at `now` would be changed on its way to `to`. */
export function changeDue(now: RecordVersions, to: RecordVersions = NEWEST_VERSIONS): boolean {
  return (
    now.database < to.database ||
    now.format < to.format ||
    (now.knowledge !== null && to.knowledge !== null && now.knowledge < to.knowledge)
  );
}

/** The copy kept in `kept`, or null when there is none that names what it holds. */
export async function readRecordCopy(kept: string): Promise<RecordCopy | null> {
  try {
    return manifestSchema.parse(JSON.parse(await readFile(join(kept, COPY_MANIFEST), "utf8")));
  } catch {
    return null;
  }
}

/**
 * Whether the kept copy is of the record as it stood before an update that
 * began and never finished. Each migration commits by itself, so a start that
 * ends between two leaves a record no version was meant to open: that record
 * must never replace the copy.
 */
async function partWay(kept: string, now: RecordVersions): Promise<boolean> {
  const copy = await readRecordCopy(kept);
  if (!copy || (await exists(join(kept, UPDATE_FINISHED)))) return false;
  return changeDue(copy.from, now);
}

/** Copies one file where a test cuts the copy short; every other caller clones or copies. */
export type CopyOneFile = (from: string, to: string) => void | Promise<void>;

export type KeepOptions = {
  /** The version of the app about to change the record. */
  app: string;
  /** What the record has had, read already by the start's own check. */
  now?: RecordVersions | null;
  copy?: CopyOneFile;
  /** The bytes free on the disk that holds a folder. */
  free?: (dir: string) => number;
};

async function sizeOf(path: string): Promise<number> {
  return (await stat(path).catch(() => null))?.size ?? 0;
}

async function sizeOfAll(dir: string, files: readonly string[]): Promise<number> {
  let bytes = 0;
  for (const file of files) bytes += await sizeOf(join(dir, file));
  return bytes;
}

function noRoom(dir: string, bytes: number, free = freeBytes): RecordCopyError {
  return new RecordCopyError("room", { needed: bytes + marginFor(bytes), free: free(dir) });
}

export async function sha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

async function toDisk(path: string): Promise<void> {
  const file = await open(path, "r+");
  try {
    await file.sync();
  } finally {
    await file.close();
  }
}

/** Puts a folder's own entries on the disk. Windows opens no folder as a file and needs no such step. */
export async function folderToDisk(dir: string): Promise<void> {
  if (hostPlatform() === "win32") return;
  const folder = await open(dir, "r");
  try {
    await folder.sync();
  } finally {
    await folder.close();
  }
}

async function cloned(from: string, to: string): Promise<boolean> {
  try {
    if (hostPlatform() === "darwin") await cloneEntry(from, to);
    else await copyFile(from, to, constants.COPYFILE_FICLONE_FORCE);
    return true;
  } catch {
    await rm(to, { force: true });
    return false;
  }
}

/**
 * Copies `files` from one folder to another, each checked against its source
 * and on the disk before this answers. A disk that clones shares the blocks
 * and needs no room; any other is asked for the room first, so a copy that
 * cannot fit writes nothing.
 */
export async function copyFiles(
  fromDir: string,
  toDir: string,
  files: readonly string[],
  options: Pick<KeepOptions, "copy" | "free"> = {},
): Promise<void> {
  const bytes = await sizeOfAll(fromDir, files);
  let asked = false;
  for (const file of files) {
    const from = join(fromDir, file);
    if (!(await exists(from))) continue;
    const to = join(toDir, file);
    await mkdir(dirname(to), { recursive: true, mode: 0o700 });
    if (!options.copy && (await cloned(from, to))) continue;
    if (!asked) {
      const refusal = noRoom(toDir, bytes, options.free);
      if (refusal.room && refusal.room.free < refusal.room.needed) throw refusal;
      asked = true;
    }
    await (options.copy ?? copyFile)(from, to);
    if ((await sha256(from)) !== (await sha256(to)))
      throw new Error(`the copy of ${file} does not match it`);
    await toDisk(to);
  }
}

/** Puts a database's write-ahead log into it, so the copy is one file that one rename puts back. */
async function foldLog(path: string): Promise<void> {
  if (!(await exists(path))) return;
  const db = new Database(path, { fileMustExist: true });
  try {
    db.pragma("wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}

/**
 * Keeps a copy of the record in `dir` inside the data folder, before anything
 * opens the record; the caller holds the folder's lock. Made beside its place
 * and moved there whole, so whatever ends it early leaves the older copy, and
 * the record, as they were. Throws `RecordCopyError`, and the caller then
 * leaves the record closed.
 */
export async function keepRecordCopy(
  dataDir: string,
  dir: string,
  from: RecordVersions,
  options: KeepOptions,
): Promise<string> {
  const kept = join(dataDir, dir);
  const partial = `${kept}.partial`;
  const older = `${kept}.older`;
  try {
    // An end between the two renames below left the older copy under this name.
    if (!(await exists(kept)) && (await exists(older))) await rename(older, kept);
    await rm(partial, { recursive: true, force: true });
    if (await partWay(kept, from)) return kept;
    await mkdir(partial, { recursive: true, mode: 0o700 });
    await copyFiles(dataDir, partial, RECORD_FILES, options);
    const files: RecordCopy["files"] = [];
    for (const database of RECORD_DATABASES) await foldLog(join(partial, database));
    for (const file of [...RECORD_DATABASES, FORMAT_MARKER]) {
      const path = join(partial, file);
      if (!(await exists(path))) continue;
      await toDisk(path);
      files.push({
        path: manifestPath(file),
        size: await sizeOf(path),
        sha256: await sha256(path),
      });
    }
    const manifest: RecordCopy = {
      schemaVersion: 1,
      madeAt: new Date().toISOString(),
      madeBy: options.app,
      from,
      to: NEWEST_VERSIONS,
      files,
    };
    await writeFile(join(partial, COPY_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, {
      mode: 0o600,
    });
    await toDisk(join(partial, COPY_MANIFEST));
    await folderToDisk(partial);
    await rm(older, { recursive: true, force: true });
    if (await exists(kept)) await rename(kept, older);
    await rename(partial, kept);
    await folderToDisk(dataDir);
    await rm(older, { recursive: true, force: true });
    return kept;
  } catch (error) {
    // What was copied so far is what fills the disk; the next start copies again.
    await rm(partial, { recursive: true, force: true }).catch(() => {});
    if (error instanceof RecordCopyError) throw error;
    if (isNoRoom(error)) {
      throw noRoom(dataDir, await sizeOfAll(dataDir, RECORD_FILES), options.free);
    }
    throw new RecordCopyError("failed", undefined, error);
  }
}

/**
 * The copy an installed update keeps before it first changes the record, or
 * null when this version changes nothing in how it is saved. `databaseHad` is
 * what the start's own check read, so a large database is read once.
 */
export async function keepRecordBeforeUpdate(
  dataDir: string,
  databaseHad: number | null,
  options: KeepOptions,
): Promise<string | null> {
  const now = await recordVersions(dataDir, databaseHad);
  if (!now || !changeDue(now)) return null;
  return keepRecordCopy(dataDir, UPDATE_COPY_DIR, now, options);
}

/**
 * Notes, once a start got all the way through, that the update each kept copy
 * precedes is done. Both copies, since either way of running may finish what
 * the other began.
 */
export async function noteUpdateFinished(dataDir: string): Promise<void> {
  for (const dir of [UPDATE_COPY_DIR, SOURCE_RUN_COPY_DIR]) {
    const kept = join(dataDir, dir);
    if (!(await readRecordCopy(kept)) || (await exists(join(kept, UPDATE_FINISHED)))) continue;
    await writeFile(join(kept, UPDATE_FINISHED), "", { mode: 0o600 });
  }
}

/** This version has started in full, so the next update copies the record afresh. */
export async function noteStartedInFull(dataDir: string): Promise<void> {
  await noteUpdateFinished(dataDir).catch((error: Error) =>
    console.warn(`[data folder] could not note the finished update: ${error.message}`),
  );
}
