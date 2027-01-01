import { writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  afterLine,
  type LineScan,
  linePiecesBack,
  lineScanStart,
  PIECE_BYTES,
  takeBytes,
} from "./lineScan";

/** The rule a byte at a time: a newline ends the line begun after the last one. */
function byteByByte(file: Buffer): { lines: [number, string][]; partial: string } {
  const lines: [number, string][] = [];
  let at = 0;
  let line: number[] = [];
  for (const [index, byte] of file.entries()) {
    if (byte === 0x0a) {
      lines.push([at, Buffer.from(line).toString("hex")]);
      at = index + 1;
      line = [];
    } else line.push(byte);
  }
  return { lines, partial: Buffer.from(line).toString("hex") };
}

function* files(length: number): Generator<Buffer> {
  // A newline, a plain byte and the two bytes of "é", which a cut may part.
  const alphabet = [0x0a, 0x61, 0xc3, 0xa9];
  for (let n = 0; n < alphabet.length ** length; n++) {
    yield Buffer.from(
      Array.from({ length }, (_, at) => alphabet[Math.floor(n / alphabet.length ** at) % 4] ?? 0),
    );
  }
}

describe("reading lines a piece at a time", () => {
  it("finds the same lines, places and unfinished end for every file of up to 6 bytes and every cut of it", () => {
    let checked = 0;
    for (let length = 0; length <= 6; length++) {
      for (const file of files(length)) {
        const whole = byteByByte(file);
        for (let cuts = 0; cuts < 2 ** Math.max(0, length - 1); cuts++) {
          let scan: LineScan = lineScanStart();
          const lines: [number, string][] = [];
          let from = 0;
          for (let end = 1; end <= length; end++) {
            if (end < length && !(cuts & (1 << (end - 1)))) continue;
            const taken = takeBytes(scan, file.subarray(from, end));
            for (const { at, bytes } of taken.lines) {
              lines.push([at, bytes.toString("hex")]);
              if (!file.subarray(at, at + bytes.length).equals(bytes)) throw new Error("misplaced");
            }
            scan = taken.next;
            from = end;
          }
          const found = { lines, partial: scan.partial.toString("hex") };
          // One comparison per cut, without an `expect` for each of the 150,000.
          if (JSON.stringify(found) !== JSON.stringify(whole) || scan.offset !== length)
            expect({ file: file.toString("hex"), cuts, ...found }).toEqual(whole);
          checked += 1;
        }
      }
    }
    expect(checked).toBe(1 + 4 + 16 * 2 + 64 * 4 + 256 * 8 + 1024 * 16 + 4096 * 32);
  });

  it("may stop after any line and carry on from there", () => {
    const file = Buffer.from("one\n\ntwo\nthr");
    const { lines, next } = takeBytes(lineScanStart(), file);
    expect(lines).toHaveLength(3);
    for (const [index, line] of lines.entries()) {
      const stopped = afterLine(line);
      const rest = takeBytes(stopped, file.subarray(stopped.offset));
      expect(rest).toEqual({ lines: lines.slice(index + 1), next });
    }
  });
});

/**
 * INA-729: a transcript too large for one read is read from its end in
 * pieces. Wherever a read lands in a line, the pieces hold every line whole,
 * once, at the place it stands in the file.
 */
it.each([
  { case: "short lines", lengths: Array.from({ length: 40_000 }, (_, n) => n % 97) },
  { case: "a newline at each edge of a read", lengths: [PIECE_BYTES - 1, PIECE_BYTES - 1, 0, 5] },
  { case: "lines longer than several reads", lengths: [7, 5 * PIECE_BYTES + 3, 2, PIECE_BYTES, 9] },
  { case: "one line", lengths: [3 * PIECE_BYTES] },
])("reads a file's lines from its end: $case", async ({ lengths }) => {
  const text = lengths.map((length, n) => `${String(n % 10).repeat(length)}\n`).join("");
  const file = join(scratchDir("miko-crew-lines-back-"), "session.jsonl");
  for (const written of [text, `${text}still being writ`]) {
    writeFileSync(file, written);
    const source = await open(file);
    const pieces: { start: number; text: string }[] = [];
    try {
      for await (const { start, lines } of linePiecesBack(source, written.length))
        pieces.unshift({ start, text: lines.toString("utf8") });
    } finally {
      await source.close();
    }
    expect(pieces.map((piece) => piece.text).join("") === written).toBe(true);
    for (const { start, text: held } of pieces) {
      expect(written.startsWith(held, start)).toBe(true);
      expect(start === 0 || written[start - 1] === "\n").toBe(true);
    }
  }
});
