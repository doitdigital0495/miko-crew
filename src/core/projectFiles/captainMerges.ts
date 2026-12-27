import type { ChangeRecord } from "@shared/change";
import { APP_MERGES_COUNT } from "./appMergesCount";

/**
 * A merge that counts as the captain's: the commit it left the default
 * branch at, and for a local land or a plain Git push the commit that
 * branch stood at before, since a fast-forward lands every commit between
 * them and `sha` alone names only the last.
 */
export type CaptainMerge = { sha: string; from?: string; source?: string };

/**
 * The merges that count as the captain's on a repository's default branch,
 * from the change records' receipts (docs/project-files.md, "Which text
 * runs"): a merged receipt the captain's click wrote names its commit. A
 * merge the app made on its own, by the project's autonomy or a standing
 * direction, carries no `by` and does not count, one that put in a later
 * push says `approved` false, and a discarded or closed change landed
 * nothing.
 */
export function captainMergeCommits(
  changes: readonly (Pick<ChangeRecord, "repoId" | "receipt"> &
    Partial<Pick<ChangeRecord, "handle">>)[],
  repoId: string,
): CaptainMerge[] {
  return changes.flatMap((change) =>
    change.repoId === repoId &&
    change.receipt?.outcome === "merged" &&
    (APP_MERGES_COUNT
      ? change.receipt.approved === true
      : change.receipt.by === "captain" && change.receipt.approved !== false) &&
    change.receipt.sha
      ? [
          {
            sha: change.receipt.sha,
            ...(change.handle &&
            change.receipt.from &&
            change.receipt.head &&
            change.receipt.head !== change.receipt.sha
              ? { source: change.receipt.head }
              : {}),
            ...(change.receipt.from ? { from: change.receipt.from } : {}),
          },
        ]
      : [],
  );
}
