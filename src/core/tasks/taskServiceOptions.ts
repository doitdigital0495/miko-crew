import type { RepoView } from "@shared/repos";
import type { PolicyRepo } from "@shared/taskPolicies";
import type { AppDatabase } from "../storage/db";

export type TaskServiceOptions = {
  db: AppDatabase;
  /** Share the host's read-only facts alongside one synchronous task projection. */
  readFacts?<T>(read: () => T): T;
  /** Delivery posture lookup for delivery facts; absent means local-only. */
  repos?: {
    get(
      id: string,
    ):
      | (PolicyRepo &
          Partial<
            Pick<
              RepoView,
              "name" | "origin" | "kind" | "runsIn" | "runsOn" | "batchBranch" | "batchNames"
            >
          >)
      | undefined;
  };
  now?: () => number;
  /**
   * Dev boot assertion (design section 5): the migrated record columns
   * SQLite could not make NOT NULL are checked here instead. On in a dev
   * build; a packaged app logs and continues.
   */
  strict?: boolean;
};
