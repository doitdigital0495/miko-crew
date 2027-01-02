import { type KeptFile, type KeptHandle, openKept } from "./packedSession.ts";

/**
 * How much of a saved file is read at a time. A first mate keeps gigabytes
 * of conversations, and what a read holds lies outside the JavaScript heap,
 * where it is let go only at a full collection: files read whole added
 * gigabytes to the app's memory within one pass, and no single read holds a
 * file over 2 GiB.
 */
export const PIECE_BYTES = 1024 * 1024;
const NEWLINE = 0x0a;

/**
 * A file's bytes a piece at a time, ending with an empty piece; a missing file
 * has none. Each piece is written over by the next read.
 */
export function* piecesOf(file: string): Generator<Buffer> {
  let kept: KeptFile;
  try {
    kept = openKept(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  try {
    const piece = Buffer.allocUnsafe(PIECE_BYTES);
    let position = 0;
    let read: number;
    do {
      read = kept.read(piece, 0, piece.length, position);
      position += read;
      yield piece.subarray(0, read);
    } while (read > 0);
  } finally {
    kept.close();
  }
}

/**
 * Each line of a JSON-lines file that holds `text`, oldest first; a missing
 * file has none. The file is read a piece at a time and only a line that holds
 * `text` becomes a string, so asking for one line of a large file keeps
 * nothing of the rest. The last line counts without its newline too: a stop
 * can cut that alone, and `AppendLog.read` takes such a line as whole.
 */
export function* linesHolding(file: string, text: string): Generator<string> {
  const wanted = Buffer.from(text);
  let unfinished = Buffer.alloc(0);
  for (const piece of piecesOf(file)) {
    const bytes = Buffer.concat([unfinished, piece]);
    const whole = piece.length === 0 ? bytes : bytes.subarray(0, bytes.lastIndexOf(NEWLINE) + 1);
    let at = whole.indexOf(wanted);
    while (at >= 0) {
      const newline = whole.indexOf(NEWLINE, at);
      const end = newline < 0 ? whole.length : newline;
      yield whole.toString("utf8", whole.lastIndexOf(NEWLINE, at) + 1, end);
      at = whole.indexOf(wanted, end);
    }
    unfinished = bytes.subarray(whole.length);
  }
}

/** Whole lines of a file, with where they start in it. */
type LinePiece = { start: number; lines: Buffer };

/**
 * A JSON-lines file's whole lines from byte `from`, a piece at a time, read
 * off the main thread. Every piece is read into the same buffer, so one is
 * gone once the next is asked for; only a line longer than the buffer makes
 * it grow. A newline is a byte no UTF-8 character holds inside it, so each
 * piece decodes on its own. The text after the last newline may be a line
 * still being written, so it is given, last, only when `unfinished` asks.
 */
export async function* linePieces(
  source: Pick<KeptHandle, "read">,
  { from = 0, unfinished = false }: { from?: number; unfinished?: boolean } = {},
): AsyncGenerator<LinePiece> {
  let held = Buffer.allocUnsafe(PIECE_BYTES);
  let filled = 0;
  let start = from;
  for (;;) {
    if (filled === held.length) held = Buffer.concat([held], held.length * 2);
    const { bytesRead } = await source.read(held, filled, held.length - filled, start + filled);
    if (bytesRead === 0) break;
    const newline = held.subarray(filled, filled + bytesRead).lastIndexOf(NEWLINE);
    const whole = filled + newline + 1;
    filled += bytesRead;
    if (newline === -1) continue;
    yield { start, lines: held.subarray(0, whole) };
    held.copyWithin(0, whole, filled);
    start += whole;
    filled -= whole;
  }
  if (unfinished && filled > 0) yield { start, lines: held.subarray(0, filled) };
}

/**
 * The lines that stand before byte `end`, a piece at a time from the last to
 * the first, for what is looked for near a long file's end. Lines within a
 * piece keep the file's order. The buffer is shared as in `linePieces`; what
 * it holds of a line whose start is still to be read stays at its end.
 */
export async function* linePiecesBack(
  source: Pick<KeptHandle, "read">,
  end: number,
): AsyncGenerator<LinePiece> {
  let held = Buffer.allocUnsafe(PIECE_BYTES);
  let at = held.length;
  let position = end;
  while (position > 0) {
    if (at === 0) {
      at = held.length;
      held = Buffer.concat([Buffer.allocUnsafe(at), held]);
    }
    const length = Math.min(at, position);
    const { bytesRead } = await source.read(held, at - length, length, position - length);
    if (bytesRead < length) throw new Error("The file was cut shorter while it was read.");
    at -= length;
    position -= length;
    const first = position === 0 ? at : held.indexOf(NEWLINE, at) + 1;
    // No newline yet, or only the one that ends the line still missing its start.
    if (position > 0 && (first === 0 || first === held.length)) continue;
    yield { start: position + first - at, lines: held.subarray(first) };
    const kept = first - at;
    held.copyWithin(held.length - kept, at, first);
    at = held.length - kept;
  }
}

/**
 * Each line of a file's bytes, one at a time, the last with or without its
 * newline. A whole file is never one string: in Electron every thread shares
 * one region of JavaScript memory, and a string the size of a long session
 * can find no unbroken room in it and end the app (docs/freeze-recorder.md,
 * "One shared region of JavaScript memory"). Bytes live outside that region.
 */
export function* linesOf(bytes: Buffer): Generator<string> {
  for (let start = 0; start < bytes.length; ) {
    const newline = bytes.indexOf(NEWLINE, start);
    const end = newline < 0 ? bytes.length : newline;
    yield bytes.toString("utf8", start, end);
    start = end + 1;
  }
}

/**
 * Reading a file of lines a piece at a time, as a state machine: where the
 * next piece starts, and the bytes of a line whose end no piece has held yet.
 * However the file is cut into pieces, its lines and where they sit are the
 * same, and the state after a line's newline is the state a piece ending
 * there would leave, so a reader may stop between lines.
 */
export type LineScan = {
  /** Bytes of the file taken so far. */
  offset: number;
  /** The bytes after the last newline taken: a line still being written. */
  partial: Buffer;
};

/** A complete line without its newline, and where its first byte is in the file. */
export type ScannedLine = { at: number; bytes: Buffer };

export const lineScanStart = (): LineScan => ({ offset: 0, partial: Buffer.alloc(0) });

/** The state once a line has ended: nothing unfinished, and the next byte is past its newline. */
export const afterLine = (line: ScannedLine): LineScan => ({
  offset: line.at + line.bytes.length + 1,
  partial: Buffer.alloc(0),
});

/**
 * Take the file's next bytes: the lines they complete, oldest first, and the
 * state after them. The lines are views of the bytes given. The unfinished
 * line is a copy: a view would keep the whole piece alive for as long as the
 * state is held (INF-2392).
 */
export function takeBytes(
  scan: Readonly<LineScan>,
  fresh: Buffer,
): { lines: ScannedLine[]; next: LineScan } {
  const bytes = Buffer.concat([scan.partial, fresh]);
  const start = scan.offset - scan.partial.length;
  const lines: ScannedLine[] = [];
  let from = 0;
  for (let end = bytes.indexOf(0x0a); end >= 0; end = bytes.indexOf(0x0a, from)) {
    lines.push({ at: start + from, bytes: bytes.subarray(from, end) });
    from = end + 1;
  }
  return {
    lines,
    next: { offset: scan.offset + fresh.length, partial: Buffer.from(bytes.subarray(from)) },
  };
}
