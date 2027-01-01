import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * What a record folder says of its slimming (docs/task-retention.md, "The
 * limit on packed conversations"). That the file is there says output was
 * removed here, which the Crewmate tab shows for good. `files` names each
 * conversation that still stands as slimming left it, with its size on disk;
 * one written again since is no longer named.
 */
const SLIMMED_FILE = "slimmed.json";

/**
 * Each computer's marker speaks of its own files, so a record copy never
 * carries one: appended to the other's at an offset, it would read as neither.
 */
export const isSlimmedMarker = (name: string) =>
  name === SLIMMED_FILE || name === `${SLIMMED_FILE}.next`;

export type Slimmed = { files: Record<string, number> };

export function readSlimmed(dir: string): Slimmed | undefined {
  let text: string;
  try {
    text = readFileSync(join(dir, SLIMMED_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  try {
    const { files } = JSON.parse(text) as Partial<Slimmed>;
    return { files: files ?? {} };
  } catch {
    // Cut off by a crash: output was removed, and which files is read again.
    return { files: {} };
  }
}

export function writeSlimmed(dir: string, slimmed: Slimmed): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, SLIMMED_FILE);
  writeFileSync(`${file}.next`, JSON.stringify(slimmed), { mode: 0o600 });
  renameSync(`${file}.next`, file);
}

/** These conversations stand there anew, as when written again from a fuller copy. */
export function forgetSlimmed(dir: string, names: readonly string[]): void {
  const slimmed = readSlimmed(dir);
  if (!slimmed) return;
  for (const name of names) delete slimmed.files[name];
  writeSlimmed(dir, slimmed);
}
