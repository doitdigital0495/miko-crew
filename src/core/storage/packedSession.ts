import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  read,
  readdirSync,
  readSync,
  renameSync,
  rmSync,
  type Stats,
  statSync,
  unlinkSync,
} from "node:fs";
import { type FileHandle, open, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { constants, zstdCompress, zstdDecompress, zstdDecompressSync } from "node:zlib";

/**
 * A closed task's conversation, kept compressed (docs/saved-data/packed-conversations.md).
 *
 * A conversation keeps its one name, `<name>.jsonl`, wherever a record, a
 * token or a reader names it; packed, its bytes stand beside that name in
 * `<name>.jsonl.zst`. Every reader opens it through `openKept`, `keptStat`
 * and `readKept`, which find it in either form and always speak of the
 * conversation's own bytes, so an offset means the same in both.
 *
 * The packed file is standard Zstandard: frames that each hold 4 MB of the
 * conversation and stand on their own, then the seekable format's table of
 * their sizes in a frame every decoder passes over. A read opens only the
 * frames it needs, and `zstd -d` gives the whole file.
 *
 * No imports beyond Node's own: the offline scripts load the session reader,
 * and this with it, through Node's type stripping.
 */

export const PACKED_SUFFIX = ".zst";
const CONVERSATION = ".jsonl";
/** What a packed or unpacked file is written as until it is whole; a later write starts it over. */
const NEXT_SUFFIX = ".next";

/** Larger frames packed no smaller when measured on real conversations, and each read opens one whole. */
const FRAME_BYTES = 4 * 1024 * 1024;
/** Levels past 9 took twice as long for a hundredth less. */
const LEVEL = 9;

const TABLE_MAGIC = 0x184d2a5e;
const FOOTER_MAGIC = 0x8f92eab1;
const TABLE_HEADER_BYTES = 8;
const TABLE_ENTRY_BYTES = 8;
const FOOTER_BYTES = 9;

const compress = promisify(zstdCompress) as (
  bytes: Uint8Array,
  options: { params: Record<number, number> },
) => Promise<Buffer>;
const decompress = promisify(zstdDecompress) as (bytes: Uint8Array) => Promise<Buffer>;
const readApart = promisify(read);

export function isPacked(file: string): boolean {
  return file.endsWith(CONVERSATION + PACKED_SUFFIX);
}

/** Whether a file is one a pack or an unpack is still writing, or left when it was cut off. */
export function isHalfWritten(file: string): boolean {
  return file.endsWith(NEXT_SUFFIX) && isConversation(file.slice(0, -NEXT_SUFFIX.length));
}

/** The name of the other form of a conversation. */
export function otherFormOf(file: string): string {
  return isPacked(file) ? conversationNameOf(file) : file + PACKED_SUFFIX;
}

/** The conversation's own name, whichever form `file` names. */
export function conversationNameOf(file: string): string {
  return isPacked(file) ? file.slice(0, -PACKED_SUFFIX.length) : file;
}

/** Whether a file is a conversation, in either form. */
export function isConversation(file: string): boolean {
  return conversationNameOf(file).endsWith(CONVERSATION);
}

/** The conversation names among a folder's file names, each once, whichever forms hold them. */
export function conversationNames(names: readonly string[]): string[] {
  return [...new Set(names.filter(isConversation).map(conversationNameOf))];
}

/**
 * The path of the form that holds a conversation now: its own name while that
 * is there, else its packed file. Another file, or one gone, keeps its path.
 */
export function heldAt(file: string): string {
  const own = conversationNameOf(file);
  if (!own.endsWith(CONVERSATION) || existsSync(own)) return own;
  const packed = own + PACKED_SUFFIX;
  return existsSync(packed) ? packed : file;
}

/** `file` while it is there, else the other form of the conversation it names. */
export function stillAt(file: string): string {
  return existsSync(file) ? file : heldAt(file);
}

/** A conversation's file on disk, with the size of the conversation itself. */
export type KeptStat = { ino: number; size: number; mtimeMs: number; ctimeMs: number };

type Frame = { at: number; bytes: number; from: number; size: number };
type Table = { frames: Frame[]; size: number };

function malformed(why: string): Error {
  // i18n-exempt: written to the log; a screen says only that the transcript is unreadable
  return new Error(`A packed conversation cannot be read (${why}).`);
}

/** The frames a seek table names; throws unless they and the table fill the file exactly. */
function tableOf(tail: Buffer, fileBytes: number): Table {
  const count = tail.readUInt32LE(tail.length - FOOTER_BYTES);
  const table = tail.subarray(tail.length - tableBytes(count));
  if (table.readUInt32LE(0) !== TABLE_MAGIC) throw malformed("table-kind");
  const frames: Frame[] = [];
  let at = 0;
  let from = 0;
  for (let entry = 0; entry < count; entry += 1) {
    const place = TABLE_HEADER_BYTES + entry * TABLE_ENTRY_BYTES;
    const bytes = table.readUInt32LE(place);
    const size = table.readUInt32LE(place + 4);
    frames.push({ at, bytes, from, size });
    at += bytes;
    from += size;
  }
  if (at + table.length !== fileBytes) throw malformed("table-size");
  return { frames, size: from };
}

function tableBytes(count: number): number {
  return TABLE_HEADER_BYTES + count * TABLE_ENTRY_BYTES + FOOTER_BYTES;
}

function tableFrom(frames: readonly { bytes: number; size: number }[]): Buffer {
  const table = Buffer.alloc(tableBytes(frames.length));
  table.writeUInt32LE(TABLE_MAGIC, 0);
  table.writeUInt32LE(table.length - TABLE_HEADER_BYTES, 4);
  frames.forEach(({ bytes, size }, entry) => {
    const place = TABLE_HEADER_BYTES + entry * TABLE_ENTRY_BYTES;
    table.writeUInt32LE(bytes, place);
    table.writeUInt32LE(size, place + 4);
  });
  table.writeUInt32LE(frames.length, table.length - FOOTER_BYTES);
  table.writeUInt32LE(FOOTER_MAGIC, table.length - 4);
  return table;
}

function readFully(fd: number, position: number, length: number): Buffer {
  const buffer = Buffer.allocUnsafe(length);
  let read = 0;
  while (read < length) {
    const count = readSync(fd, buffer, read, length - read, position + read);
    if (count === 0) throw malformed("ends-early");
    read += count;
  }
  return buffer;
}

/** `readFully`, off the main thread. */
async function readFullyApart(fd: number, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.allocUnsafe(length);
  let filled = 0;
  while (filled < length) {
    const { bytesRead } = await readApart(fd, buffer, filled, length - filled, position + filled);
    if (bytesRead === 0) throw malformed("ends-early");
    filled += bytesRead;
  }
  return buffer;
}

/** How many files' tables are remembered: a listing asks each one's size again and again. */
const TABLES_MAX = 512;
/** A follower reads a conversation in slices far smaller than a frame, each through its own open. */
const OPENED_FRAMES_MAX = 2;

const tables = new Map<string, Table>();
const openedFrames = new Map<string, Buffer>();

function remember<T>(held: Map<string, T>, key: string, value: T, max: number): T {
  held.delete(key);
  held.set(key, value);
  for (const oldest of held.keys()) {
    if (held.size <= max) break;
    held.delete(oldest);
  }
  return value;
}

function keyOf(file: string, { ino, size, mtimeMs, ctimeMs }: Stats): string {
  return `${file}:${ino}:${size}:${mtimeMs}:${ctimeMs}`;
}

function readTable(fd: number, file: string, facts: Stats): { key: string; table: Table } {
  const key = keyOf(file, facts);
  const known = tables.get(key);
  if (known) return { key, table: known };
  if (facts.size < tableBytes(0)) throw malformed("too-short");
  const footer = readFully(fd, facts.size - FOOTER_BYTES, FOOTER_BYTES);
  // Its descriptor byte says what else a table's entries hold; this writer adds nothing.
  if (footer.readUInt32LE(5) !== FOOTER_MAGIC || footer[4] !== 0) throw malformed("no-table");
  const length = tableBytes(footer.readUInt32LE(0));
  if (length > facts.size) throw malformed("table-size");
  const table = tableOf(readFully(fd, facts.size - length, length), facts.size);
  return { key, table: remember(tables, key, table, TABLES_MAX) };
}

/** A conversation open for reading at its own offsets. */
export type KeptFile = {
  stat(): KeptStat;
  /** Fills `buffer` from byte `position` of the conversation; fewer bytes only at its end. */
  read(buffer: Buffer, offset: number, length: number, position: number): number;
  close(): void;
};

class PackedFile implements KeptFile {
  private readonly fd: number;
  readonly facts: Stats;
  private readonly key: string;
  private readonly table: Table;
  // Written out, not a constructor parameter: plain Node runs this file and strips types only.
  private readonly handle: FileHandle | undefined;

  /** A `handle` already open on the file stays its opener's to close. */
  constructor(file: string, handle?: FileHandle) {
    this.handle = handle;
    this.fd = handle?.fd ?? openSync(file, "r");
    try {
      this.facts = fstatSync(this.fd);
      ({ key: this.key, table: this.table } = readTable(this.fd, file, this.facts));
    } catch (error) {
      this.close();
      throw error;
    }
  }

  stat(): KeptStat {
    const { ino, mtimeMs, ctimeMs } = this.facts;
    return { ino, size: this.table.size, mtimeMs, ctimeMs };
  }

  read(buffer: Buffer, offset: number, length: number, position: number): number {
    let read = 0;
    while (read < length) {
      const place = this.frameAt(position + read);
      if (!place) break;
      const bytes =
        this.opened(place) ??
        this.keep(place, zstdDecompressSync(readFully(this.fd, place.frame.at, place.frame.bytes)));
      read += copyFrom(bytes, place, buffer, offset + read, length - read, position + read);
    }
    return read;
  }

  /** `read` with its frames opened off the main thread. */
  async readApart(
    buffer: Buffer,
    offset: number,
    length: number,
    position: number,
  ): Promise<number> {
    let read = 0;
    while (read < length) {
      const place = this.frameAt(position + read);
      if (!place) break;
      const bytes =
        this.opened(place) ??
        this.keep(
          place,
          await decompress(await readFullyApart(this.fd, place.frame.at, place.frame.bytes)),
        );
      read += copyFrom(bytes, place, buffer, offset + read, length - read, position + read);
    }
    return read;
  }

  close(): void {
    if (!this.handle) closeSync(this.fd);
  }

  private frameAt(position: number): { frame: Frame; index: number } | undefined {
    if (position >= this.table.size) return undefined;
    let low = 0;
    let high = this.table.frames.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((this.table.frames[middle]?.from ?? 0) <= position) low = middle;
      else high = middle - 1;
    }
    const frame = this.table.frames[low];
    return frame && { frame, index: low };
  }

  private opened({ index }: { index: number }): Buffer | undefined {
    return openedFrames.get(`${this.key}:${index}`);
  }

  private keep({ frame, index }: { frame: Frame; index: number }, bytes: Buffer): Buffer {
    if (bytes.length !== frame.size) throw malformed("frame-size");
    return remember(openedFrames, `${this.key}:${index}`, bytes, OPENED_FRAMES_MAX);
  }
}

function copyFrom(
  bytes: Buffer,
  { frame }: { frame: Frame },
  into: Buffer,
  offset: number,
  length: number,
  position: number,
): number {
  const from = position - frame.from;
  return bytes.copy(into, offset, from, Math.min(bytes.length, from + length));
}

class PlainFile implements KeptFile {
  private readonly fd: number;

  constructor(file: string) {
    this.fd = openSync(file, "r");
  }

  stat(): KeptStat {
    return fstatSync(this.fd);
  }

  read(buffer: Buffer, offset: number, length: number, position: number): number {
    return readSync(this.fd, buffer, offset, length, position);
  }

  close(): void {
    closeSync(this.fd);
  }
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

/** Opens a file; a conversation packed since is opened packed. Throws as `openSync` does. */
export function openKept(file: string): KeptFile {
  if (isPacked(file)) return new PackedFile(file);
  try {
    return new PlainFile(file);
  } catch (error) {
    if (!isMissing(error) || !isConversation(file)) throw error;
    try {
      return new PackedFile(file + PACKED_SUFFIX);
    } catch (packed) {
      // Neither form is there: the caller is told of the name it asked for.
      throw isMissing(packed) ? error : packed;
    }
  }
}

export function keptStat(file: string): KeptStat {
  if (!isPacked(file)) {
    try {
      return statSync(file);
    } catch (error) {
      if (!isMissing(error) || !isConversation(file)) throw error;
    }
  }
  const packed = isPacked(file) ? file : file + PACKED_SUFFIX;
  const facts = statSync(packed, { throwIfNoEntry: false });
  const table = facts && tables.get(keyOf(packed, facts));
  if (facts && table)
    return { ino: facts.ino, size: table.size, mtimeMs: facts.mtimeMs, ctimeMs: facts.ctimeMs };
  const kept = openKept(file);
  try {
    return kept.stat();
  } finally {
    kept.close();
  }
}

/** A whole conversation's bytes. */
export function readKept(file: string): Buffer {
  const kept = openKept(file);
  try {
    let bytes = Buffer.allocUnsafe(kept.stat().size);
    let read = 0;
    for (;;) {
      // One byte more than it says finds what a writer added meanwhile, as `readFileSync` does.
      if (read === bytes.length) bytes = Buffer.concat([bytes], bytes.length + 64 * 1024);
      const count = kept.read(bytes, read, bytes.length - read, read);
      if (count === 0) return bytes.subarray(0, read);
      read += count;
    }
  } finally {
    kept.close();
  }
}

/** A conversation open for reading off the main thread; the shape of a `FileHandle` its readers use. */
export type KeptHandle = {
  stat(): Promise<KeptStat>;
  read(
    buffer: Buffer,
    offset: number,
    length: number,
    position: number,
  ): Promise<{ bytesRead: number }>;
  /** All of it, on a handle read only at given positions before. */
  readFile(): Promise<Buffer>;
  close(): Promise<void>;
};

export async function openKeptApart(file: string): Promise<KeptHandle> {
  if (!isPacked(file)) {
    try {
      return await open(file, "r");
    } catch (error) {
      if (!isMissing(error) || !isConversation(file)) throw error;
    }
  }
  // Unpacked while the open above was asked, it is there under its own name again.
  const kept = openKept(file);
  if (!(kept instanceof PackedFile)) {
    kept.close();
    return await open(file, "r");
  }
  return apart(kept);
}

/**
 * A conversation read through a `handle` its opener checked, such as one that
 * follows no link; closing the answer closes the handle, and so does a throw.
 */
export async function keptFrom(handle: FileHandle, file: string): Promise<KeptHandle> {
  if (!isPacked(file)) return handle;
  try {
    return { ...apart(new PackedFile(file, handle)), close: () => handle.close() };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

/** `keptStat`, off the main thread. */
export async function keptStatApart(file: string): Promise<KeptStat> {
  const kept = await openKeptApart(file);
  try {
    return await kept.stat();
  } finally {
    await kept.close();
  }
}

/** Writes a packed file of `pieces`, whole and on the disk when it answers. */
export async function writePacked(
  target: string,
  pieces: AsyncIterable<Buffer | string>,
  mode: number,
): Promise<void> {
  const out = await open(target, "w", mode);
  try {
    const frames: { bytes: number; size: number }[] = [];
    const frame = Buffer.allocUnsafe(FRAME_BYTES);
    let filled = 0;
    const flush = async () => {
      if (filled === 0) return;
      const bytes = await compress(frame.subarray(0, filled), {
        params: {
          [constants.ZSTD_c_compressionLevel]: LEVEL,
          [constants.ZSTD_c_enableLongDistanceMatching]: 1,
          [constants.ZSTD_c_checksumFlag]: 1,
        },
      });
      await out.writeFile(bytes);
      frames.push({ bytes: bytes.length, size: filled });
      filled = 0;
    };
    for await (const piece of pieces) {
      const bytes = typeof piece === "string" ? Buffer.from(piece) : piece;
      for (let from = 0; from < bytes.length; ) {
        const copied = bytes.copy(frame, filled, from);
        filled += copied;
        from += copied;
        if (filled === frame.length) await flush();
      }
    }
    await flush();
    await out.writeFile(tableFrom(frames));
    // A umask narrows the mode a file is made with.
    await out.chmod(mode);
    await out.sync();
  } finally {
    await out.close();
  }
}

async function* piecesFrom(source: KeptHandle, length: number): AsyncGenerator<Buffer> {
  const piece = Buffer.allocUnsafe(Math.min(FRAME_BYTES, length));
  for (let position = 0; position < length; ) {
    const wanted = Math.min(piece.length, length - position);
    const { bytesRead } = await source.read(piece, 0, wanted, position);
    // i18n-exempt: written to the log, never shown to a person
    if (bytesRead === 0) throw new Error("A conversation was cut shorter while it was read.");
    yield piece.subarray(0, bytesRead);
    position += bytesRead;
  }
}

/** Whether both hold the same first `length` bytes. */
async function sameBytes(one: KeptHandle, other: KeptHandle, length: number): Promise<boolean> {
  let position = 0;
  const against = Buffer.allocUnsafe(Math.min(FRAME_BYTES, length));
  for await (const piece of piecesFrom(one, length)) {
    let filled = 0;
    while (filled < piece.length) {
      const wanted = piece.length - filled;
      const { bytesRead } = await other.read(against, filled, wanted, position + filled);
      if (bytesRead === 0) return false;
      filled += bytesRead;
    }
    if (!piece.equals(against.subarray(0, filled))) return false;
    position += piece.length;
  }
  return true;
}

function unchanged(file: string, since: Pick<Stats, "ino" | "size" | "mtimeMs">): boolean {
  try {
    const now = statSync(file);
    return now.ino === since.ino && now.size === since.size && now.mtimeMs === since.mtimeMs;
  } catch {
    return false;
  }
}

/** Folders whose conversations stay as they are, or unpacked, by how many hold them. */
const held = new Map<string, number>();
/** Each folder's last pack or unpack asked, so no two write one file. */
const turns = new Map<string, Promise<unknown>>();

function inTurn<T>(dir: string, run: () => Promise<T>): Promise<T> {
  const next = (turns.get(dir) ?? Promise.resolve()).then(run, run);
  turns.set(dir, next);
  const done = () => {
    if (turns.get(dir) === next) turns.delete(dir);
  };
  next.then(done, done);
  return next;
}

/** What packing a conversation came to, in bytes on disk; undefined for one left as it was. */
export type Packed = { before: number; after: number } | undefined;

/**
 * Packs one conversation in place. The packed file is written beside it, read
 * back and compared with it byte for byte, and only then takes its place, in
 * one step with the last look at whether the conversation still stands as it
 * was read and `may` still allows it: a turn, a move or a scrub that came
 * meanwhile leaves the conversation as it is. At every moment one whole copy
 * is on the disk under a name its readers open.
 */
export function packConversation(file: string, may: () => boolean): Promise<Packed> {
  const dir = dirname(file);
  return inTurn(dir, async () => {
    const allowed = () => !held.has(dir) && may();
    if (!allowed()) return undefined;
    const packed = file + PACKED_SUFFIX;
    if (existsSync(packed) && !(await settle(file, allowed))) return undefined;
    let source: FileHandle;
    try {
      source = await open(file, "r");
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
    const next = packed + NEXT_SUFFIX;
    try {
      const facts = await source.stat();
      if (!facts.isFile() || facts.size === 0) return undefined;
      await writePacked(
        next,
        stoppable(piecesFrom(source, facts.size), allowed),
        facts.mode & 0o777,
      );
      const written = new PackedFile(next);
      let same: boolean;
      let after: number;
      try {
        after = statSync(next).size;
        const handle = apart(written);
        same =
          written.stat().size === facts.size &&
          after < facts.size &&
          (await sameBytes(source, handle, facts.size));
      } finally {
        written.close();
      }
      if (!same) return undefined;
      const stamp = await open(next, "r+");
      try {
        // Readers date a conversation by its file, and packing it wrote nothing in it.
        await stamp.utimes(facts.atime, facts.mtime);
      } finally {
        await stamp.close();
      }
      if (!allowed() || !unchanged(file, facts)) return undefined;
      renameSync(next, packed);
      unlinkSync(file);
      return { before: facts.size, after };
    } catch (error) {
      if (error === STOPPED) return undefined;
      throw error;
    } finally {
      await source.close();
      await rm(next, { force: true });
    }
  });
}

/** A packed conversation written again in place, and what that came to in bytes on disk. */
export type Rewrite = {
  /** The new content, from the old. */
  pieces: (source: KeptHandle) => AsyncIterable<Buffer>;
  /** Whether the new content may take the old one's place. */
  sound: (source: KeptHandle, written: KeptHandle) => Promise<boolean>;
};

/**
 * Writes a packed conversation again under the same rules as packing it: the
 * new file is read back and checked before it takes the old one's place, in
 * one step with a last look that `may` still allows it and nothing wrote the
 * old one. One that would take no less disk stays as it is. Undefined for one
 * that is not packed, is needed as it is or failed its check.
 */
export function rewritePacked(file: string, may: () => boolean, rewrite: Rewrite): Promise<Packed> {
  const dir = dirname(file);
  return inTurn(dir, async () => {
    const allowed = () => !held.has(dir) && may();
    const packed = file + PACKED_SUFFIX;
    // A plain file beside it is the one readers take (`settle`).
    if (!allowed() || (await stands(file)) || !(await stands(packed))) return undefined;
    const source = new PackedFile(packed);
    const next = packed + NEXT_SUFFIX;
    try {
      const { facts } = source;
      await writePacked(
        next,
        stoppable(rewrite.pieces(apart(source)), allowed),
        facts.mode & 0o777,
      );
      const after = (await stat(next)).size;
      if (after >= facts.size) return { before: facts.size, after: facts.size };
      const written = new PackedFile(next);
      try {
        if (!(await rewrite.sound(apart(source), apart(written)))) return undefined;
      } finally {
        written.close();
      }
      const stamp = await open(next, "r+");
      try {
        await stamp.utimes(facts.atime, facts.mtime);
      } finally {
        await stamp.close();
      }
      // Every writer of the folder takes its turn (`inTurn`), so the file holds still meanwhile.
      if (!allowed() || !unchanged(packed, facts)) return undefined;
      await rename(next, packed);
      return { before: facts.size, after };
    } catch (error) {
      if (error === STOPPED) return undefined;
      throw error;
    } finally {
      source.close();
      await rm(next, { force: true });
    }
  });
}

const stands = (file: string) =>
  stat(file).then(
    () => true,
    () => false,
  );

// i18n-exempt: caught by the pack it stops, never shown to a person
const STOPPED = new Error("A conversation is needed as it is.");

async function* stoppable<T>(pieces: AsyncIterable<T>, allowed: () => boolean): AsyncGenerator<T> {
  for await (const piece of pieces) {
    if (!allowed()) throw STOPPED;
    yield piece;
  }
}

function apart(file: PackedFile): KeptHandle {
  return {
    stat: async () => file.stat(),
    read: async (buffer, offset, length, position) => ({
      bytesRead: await file.readApart(buffer, offset, length, position),
    }),
    readFile: async () => {
      const whole = Buffer.allocUnsafe(file.stat().size);
      await file.readApart(whole, 0, whole.length, 0);
      return whole;
    },
    close: async () => file.close(),
  };
}

/**
 * A conversation found in both forms, as when a copy of its client's file came
 * after it was packed or a removal was refused: the form whose bytes the other
 * holds too goes. Two that differ both stay, and the plain one is read.
 * Answers whether the plain one alone is left.
 */
async function settle(file: string, may: () => boolean = () => true): Promise<boolean> {
  const packedPath = file + PACKED_SUFFIX;
  const plain = await open(file, "r");
  try {
    const packed = new PackedFile(packedPath);
    try {
      const facts = await plain.stat();
      const { size } = packed.stat();
      const shared = Math.min(facts.size, size);
      if (!(await sameBytes(plain, apart(packed), shared))) return false;
      if (!may() || !unchanged(file, facts)) return false;
      if (facts.size >= size) {
        rmSync(packedPath, { force: true });
        return true;
      }
      rmSync(file, { force: true });
      return false;
    } finally {
      packed.close();
    }
  } finally {
    await plain.close();
  }
}

async function unpackConversation(packed: string): Promise<void> {
  const file = conversationNameOf(packed);
  if (existsSync(file)) {
    await settle(file);
    if (existsSync(file)) return;
  }
  const source = new PackedFile(packed);
  const next = file + NEXT_SUFFIX;
  let current: boolean;
  try {
    const facts = source.facts;
    const { size } = source.stat();
    const out = await open(next, "w", facts.mode & 0o777);
    try {
      // Each frame carries its own checksum, which opening it proves.
      for await (const piece of piecesFrom(apart(source), size)) await out.writeFile(piece);
      await out.chmod(facts.mode & 0o777);
      await out.utimes(facts.atime, facts.mtime);
      await out.sync();
    } finally {
      await out.close();
    }
    // Words from outside may have been replaced in the packed file meanwhile (`SavedOutsideData`).
    current = unchanged(packed, facts);
    if (current) {
      renameSync(next, file);
      rmSync(packed, { force: true });
    }
  } finally {
    source.close();
    await rm(next, { force: true });
  }
  if (!current) await unpackConversation(packed);
}

/** Lets nothing in a folder be packed until the answer is called. */
function hold(dir: string): () => void {
  held.set(dir, (held.get(dir) ?? 0) + 1);
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    const left = (held.get(dir) ?? 1) - 1;
    if (left > 0) held.set(dir, left);
    else held.delete(dir);
  };
}

/** Runs `run` once nothing packs or unpacks in a folder, as before the folder is deleted. */
export async function withoutPacking<T>(dir: string, run: () => T | Promise<T>): Promise<T> {
  const release = hold(dir);
  try {
    return await inTurn(dir, async () => run());
  } finally {
    release();
  }
}

function packedIn(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter(isPacked)
      .map((name) => join(dir, name));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

/**
 * Keeps a folder's conversations unpacked until `release`, for what opens,
 * appends to or copies them by their own name: a session, a record's copy from
 * another computer, a move. `ready` is there only while some are packed.
 */
export function holdUnpacked(dir: string): { ready?: Promise<void>; release: () => void } {
  const release = hold(dir);
  if (packedIn(dir).length === 0) return { release };
  const ready = inTurn(dir, async () => {
    for (const packed of packedIn(dir)) await unpackConversation(packed);
  });
  return { ready, release };
}

/** Runs `run` with a folder's conversations unpacked and none packed meanwhile. */
export async function withUnpacked<T>(dir: string, run: () => Promise<T>): Promise<T> {
  const { ready, release } = holdUnpacked(dir);
  try {
    if (ready) await ready;
    return await run();
  } finally {
    release();
  }
}

/** A conversation's name without its folder or its ending, in either form. */
export function conversationIdOf(file: string): string {
  return basename(conversationNameOf(file), CONVERSATION);
}
