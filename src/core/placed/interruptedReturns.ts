import { type AppPaths, crewmateSessionsDir } from "../paths";
import type { AppDatabase } from "../storage/db";
import { tasksWithPendingAwayCopies } from "../storage/savedWork";
import { removeInterruptedReturns } from "./recordCopy";

/** Removes what a return of a task's record left half copied; a failure is logged and never ends the start. */
export async function clearInterruptedReturns(db: AppDatabase, paths: AppPaths): Promise<void> {
  try {
    await removeInterruptedReturns(
      tasksWithPendingAwayCopies(db).map((taskId) => crewmateSessionsDir(paths, taskId)),
      (error) =>
        console.warn("[record copy] could not remove interrupted returning history:", error),
    );
  } catch (error) {
    console.warn("[record copy] could not find interrupted returns:", error);
  }
}
