import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LineJournalEntry, LoadJournalEntry } from "../../src/core/placed/loadJournal";
import { JOURNAL_FILE, journalWritten } from "../../src/core/placed/loadJournal";

/** The journal in a line's folder once every entry given so far is written; none before its first. */
export async function readLoadJournal<
  T extends LoadJournalEntry | LineJournalEntry = LoadJournalEntry,
>(folder: string): Promise<T[]> {
  const file = join(folder, JOURNAL_FILE);
  await journalWritten(file);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((text) => JSON.parse(text) as T);
}
