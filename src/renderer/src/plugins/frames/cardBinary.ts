import { decodedPiece, readCardLibraryPieces } from "@shared/cardLibraryRead";

/** A card's kept binary file as the window hands it to the card's frame, in a buffer of its own. */
export async function cardBinaryBytes(name: string): Promise<ArrayBuffer> {
  const bytes = await readCardLibraryPieces(async (offset, length) =>
    decodedPiece(await window.mikocrew.cards.library(name, offset, length)),
  );
  return bytes.buffer;
}
