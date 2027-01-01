import type { Stats } from "node:fs";
import { lstat, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { claudeSessionFolders } from "../claude/claudeTranscript";
import { ClaudeFiles, sessionIdsIn } from "../integrations/outsideDataFiles";
import { type KeptHandle, openKeptApart } from "../storage/packedSession";

/**
 * The agent program's own copies of a closed task's conversations
 * (docs/task-retention.md, "The Claude client's own copy"). Only the Claude
 * client keeps one beside the app's. A copy goes only when the app's record of
 * that session holds every byte of it from the start, so a later open restores
 * it from the record (`carryTranscript`). The folder the client keeps beside a
 * transcript, for helpers' transcripts and long tool outputs, stays: the app
 * holds no copy of it.
 *
 * The caller decides that the task is closed and unheld; `may` is asked again
 * right before each file goes.
 */

const PIECE_BYTES = 1024 * 1024;
/** The client's folders run to thousands of project folders, so one listing serves a whole pass. */
const LISTING_MS = 60_000;

export type ClientCopiesRemoved = {
  removed: number;
  bytes: number;
  /** A copy was in use, changed while compared or could not be removed: ask again later. */
  again: boolean;
};

export class ClientCopies {
  private listing: { at: number; files: Promise<ClaudeFiles> } | undefined;

  constructor(
    private readonly options: {
      /** The client folders this computer's accounts run in. */
      folders: () => readonly string[];
      /** The Terminal's own folder, beside which each account's folder stands. */
      terminalFolder: string;
      log: (line: string) => void;
    },
  ) {}

  /** Removes the client's copies of every session recorded in `sessionsDir` that the record holds whole. */
  async remove(sessionsDir: string, may: () => boolean): Promise<ClientCopiesRemoved> {
    const done: ClientCopiesRemoved = { removed: 0, bytes: 0, again: false };
    const ids = sessionIdsIn(sessionsDir);
    if (ids.length === 0) return done;
    const files = await this.files();
    for (const id of ids) {
      const kept = join(sessionsDir, `${id}.jsonl`);
      for (const copy of files.transcriptsOf(id)) {
        try {
          const compared = await heldWhole(copy, kept);
          if (!compared) continue;
          // The task is asked about again after the last look at the file, as it can open during it.
          if (!may() || !unchanged(compared, await lstat(copy)) || !may()) {
            done.again = true;
            continue;
          }
          await unlink(copy);
          done.removed += 1;
          done.bytes += compared.size;
        } catch (caught) {
          if ((caught as NodeJS.ErrnoException).code === "ENOENT") continue;
          done.again = true;
          // i18n-exempt: a line in the computer's own log, read in English like its others
          this.options.log(`the client's copy of conversation ${id} stays: ${String(caught)}`);
        }
      }
    }
    return done;
  }

  private files(): Promise<ClaudeFiles> {
    const now = Date.now();
    if (!this.listing || now - this.listing.at >= LISTING_MS) {
      const folders = new Set([
        ...claudeSessionFolders(this.options.terminalFolder),
        ...this.options.folders(),
      ]);
      this.listing = { at: now, files: ClaudeFiles.list([...folders]) };
    }
    return this.listing.files;
  }
}

/**
 * The client file's stats as compared, when the record, plain or packed, begins
 * with exactly its bytes; undefined when it differs or there is no record.
 */
async function heldWhole(copy: string, kept: string): Promise<Stats | undefined> {
  const before = await lstat(copy);
  if (!before.isFile()) return undefined;
  let record: KeptHandle;
  try {
    record = await openKeptApart(kept);
  } catch (caught) {
    if ((caught as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw caught;
  }
  try {
    if ((await record.stat()).size < before.size) return undefined;
    const file = await open(copy, "r");
    try {
      const theirs = Buffer.allocUnsafe(PIECE_BYTES);
      const ours = Buffer.allocUnsafe(PIECE_BYTES);
      for (let at = 0; at < before.size; ) {
        const length = Math.min(PIECE_BYTES, before.size - at);
        const read = await filled(file, theirs, length, at);
        if (read !== length || (await filled(record, ours, length, at)) !== length)
          return undefined;
        if (!theirs.subarray(0, length).equals(ours.subarray(0, length))) return undefined;
        at += length;
      }
    } finally {
      await file.close();
    }
  } finally {
    await record.close();
  }
  return before;
}

async function filled(
  file: Pick<KeptHandle, "read">,
  buffer: Buffer,
  length: number,
  position: number,
): Promise<number> {
  let total = 0;
  while (total < length) {
    const { bytesRead } = await file.read(buffer, total, length - total, position + total);
    if (bytesRead === 0) break;
    total += bytesRead;
  }
  return total;
}

function unchanged(before: Stats, now: Stats): boolean {
  return (
    before.ino === now.ino &&
    before.size === now.size &&
    before.mtimeMs === now.mtimeMs &&
    before.ctimeMs === now.ctimeMs
  );
}
