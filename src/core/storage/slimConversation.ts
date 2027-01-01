import { createHash } from "node:crypto";
import { linePieces } from "./lineScan.ts";
import { type KeptHandle, type Packed, rewritePacked } from "./packedSession.ts";
import { slimLine, wordsAndActions } from "./slimLine.ts";

const NEWLINE = 0x0a;

/** Each line of a conversation with the newline that ends it, when it has one. */
async function* linesIn(source: KeptHandle): AsyncGenerator<{ bytes: Buffer; end: Buffer }> {
  for await (const { lines } of linePieces(source, { unfinished: true })) {
    for (let from = 0; from < lines.length; ) {
      const newline = lines.indexOf(NEWLINE, from);
      const to = newline === -1 ? lines.length : newline;
      yield { bytes: lines.subarray(from, to), end: lines.subarray(to, to + 1) };
      from = to + 1;
    }
  }
}

async function* slimmedPieces(source: KeptHandle): AsyncGenerator<Buffer> {
  for await (const { bytes, end } of linesIn(source)) {
    const line = bytes.toString("utf8");
    const next = slimLine(line);
    // Bytes that are not UTF-8 would be written back as other bytes.
    const kept = next === line || !Buffer.from(line).equals(bytes);
    yield Buffer.concat([kept ? bytes : Buffer.from(next), end]);
  }
}

async function wordsDigest(source: KeptHandle): Promise<string> {
  const digest = createHash("sha256");
  for await (const { bytes } of linesIn(source))
    digest.update(`${wordsAndActions(bytes.toString("utf8"))}\n`);
  return digest.digest("hex");
}

/**
 * Takes the tool output, pictures and thinking out of a packed conversation.
 * The new file takes the old one's place only while every line's words and
 * tool calls read the same in both.
 */
export function slimConversation(file: string, may: () => boolean): Promise<Packed> {
  return rewritePacked(file, may, {
    pieces: slimmedPieces,
    sound: async (source, written) => (await wordsDigest(source)) === (await wordsDigest(written)),
  });
}
