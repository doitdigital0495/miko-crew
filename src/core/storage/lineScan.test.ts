import { writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { linePiecesBack, PIECE_BYTES } from "./lineScan";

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
