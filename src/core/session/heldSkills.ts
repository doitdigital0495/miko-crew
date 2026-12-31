import { createHash } from "node:crypto";
import type { RunbookSkillFiles } from "../../shared/runbooks";

type SkillFiles = RunbookSkillFiles["files"];

const digests = new WeakMap<SkillFiles, string>();

/** The name two computers know one skill's files by: the same names and contents, in the same order. */
export function skillDigest(files: SkillFiles): string {
  const known = digests.get(files);
  if (known) return known;
  const hash = createHash("sha256");
  // Neither a file's name nor base64 holds a NUL, so no two sets hash the same bytes.
  for (const [name, content] of Object.entries(files))
    hash.update(name).update("\0").update(content).update("\0");
  const digest = hash.digest("hex");
  digests.set(files, digest);
  return digest;
}

/**
 * One copy of each skill's files, found by what they hold, for the home
 * (`CrewSkills`) and for a computer that runs work (`ArrivedSkills`). Every
 * session keeps the skills it was opened with, and they run to megabytes: a
 * copy per session ran the app out of memory. A kept read of the runbook
 * folders cannot give that on its own, since any fresh read makes new copies
 * beside those open sessions still hold. The files are held weakly, so they
 * go with the last session that reads them; no reader changes them.
 */
export class SkillShelf {
  private readonly held = new Map<string, WeakRef<SkillFiles>>();
  private readonly gone = new FinalizationRegistry<string>((digest) => {
    // The same files may have been held again since these were collected.
    if (!this.held.get(digest)?.deref()) this.held.delete(digest);
  });

  find(digest: string): SkillFiles | undefined {
    return this.held.get(digest)?.deref();
  }

  /** The held copy of these files, which from now on is this one when there was none. */
  share(files: SkillFiles): SkillFiles {
    const digest = skillDigest(files);
    const found = this.find(digest);
    if (found) return found;
    this.held.set(digest, new WeakRef(files));
    this.gone.register(files, digest);
    return files;
  }
}
