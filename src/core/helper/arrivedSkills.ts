import type { PlacedSpec, WorkOrderRequest } from "@shared/work";
import { SkillShelf, skillDigest } from "../session/heldSkills";

type SkillFiles = NonNullable<PlacedSpec["runbookSkills"]>[number]["files"];

/**
 * The runbook skills a home sends a computer that runs work
 * (`runbook-skills-once.md`): one copy of each for every conversation here.
 * What arrived is held until an open names it; from then on the
 * conversations hold it, and it goes with the last of them.
 */
export class ArrivedSkills {
  private readonly unopened = new Map<string, SkillFiles>();
  private readonly shelf = new SkillShelf();

  keep([{ skills }]: WorkOrderRequest<"miko:session:skills">): void {
    for (const { digest, files } of skills) {
      if (skillDigest(files) !== digest)
        throw new Error("A runbook skill arrived with another digest than the home named.");
      this.unopened.set(digest, this.shelf.share(files));
    }
  }

  /** The spec with its skills' files in it, or the digests of those not held here. */
  resolve(spec: PlacedSpec): { spec: PlacedSpec } | { needsSkills: string[] } {
    const { runbookSkillRefs: refs, ...rest } = spec;
    // A home without the change sends the files in the open itself, a copy each time.
    if (!refs)
      return rest.runbookSkills
        ? {
            spec: {
              ...rest,
              runbookSkills: rest.runbookSkills.map(({ name, files }) => ({
                name,
                files: this.shelf.share(files),
              })),
            },
          }
        : { spec };
    const missing: string[] = [];
    const runbookSkills = refs.flatMap(({ name, digest }) => {
      const files = this.unopened.get(digest) ?? this.shelf.find(digest);
      if (!files) missing.push(digest);
      return files ? [{ name, files }] : [];
    });
    if (missing.length > 0) return { needsSkills: missing };
    for (const { digest } of refs) this.unopened.delete(digest);
    return { spec: { ...rest, runbookSkills } };
  }
}
