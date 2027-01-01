import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * What a record folder says of its slimming (docs/task-retention.md, "The
 * limit on packed conversations"). `files` names each conversation that was
 * slimmed here, with the size slimming left on disk, or 0 while it is being
 * slimmed, so a stop between the two is still known.
 */
const SLIMMED_FILE = "slimmed.json";

/**
 * Each computer's marker speaks of its own files, so a record copy never
 * carries one: appended to the other's at an offset, it would read as neither.
 */
export const isSlimmedMarker = (name: string) =>
  name === SLIMMED_FILE || name === `${SLIMMED_FILE}.next`;

export type Slimmed = { files: Record<string, number> };

export async function readSlimmed(dir: string): Promise<Slimmed | undefined> {
  let text: string;
  try {
    text = await readFile(join(dir, SLIMMED_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  try {
    const { files } = JSON.parse(text) as Partial<Slimmed>;
    return { files: files ?? {} };
  } catch {
    // Cut off by a crash: which files are slimmed is read again.
    return { files: {} };
  }
}

export async function writeSlimmed(dir: string, slimmed: Slimmed): Promise<void> {
  await mkdir(dir, { recursive: true });
  const file = join(dir, SLIMMED_FILE);
  await writeFile(`${file}.next`, JSON.stringify(slimmed), { mode: 0o600 });
  await rename(`${file}.next`, file);
}

/** These conversations stand there anew, as when written again from a fuller copy. */
export async function forgetSlimmed(dir: string, names: readonly string[]): Promise<void> {
  const slimmed = await readSlimmed(dir);
  if (!slimmed) return;
  for (const name of names) delete slimmed.files[name];
  await writeSlimmed(dir, slimmed);
}
