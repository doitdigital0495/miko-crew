import { openDatabase } from "../../../src/core/storage/db";
import { TaskService } from "../../../src/core/tasks/taskService";
import { CREWMATE_FILES_TASK } from "../../fixtures/crewmateTabFiles";
import seedIdle from "./crewmate-tab-files";

export { asked } from "./crewmate-tab-files";

/** The files test's task, closed, as every slimmed one is; the test answers its transcript. */
export default function seed(userDataDir: string): void {
  seedIdle(userDataDir);
  const db = openDatabase(userDataDir);
  try {
    new TaskService({ db, strict: true }).close(CREWMATE_FILES_TASK, {
      status: "done",
      reason: "merged",
      actor: "host",
    });
  } finally {
    db.close();
  }
}
