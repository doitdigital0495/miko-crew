import type { FirstmateAgent } from "../orchestrator/firstmateAgent";
import type { CardStore } from "../storage/cardStore";
import type { TaskService } from "../tasks/taskService";
import { newestProvider, OutputReports } from "./outputReport";

/** The home's output reports, each writer's provider read from this record. */
export function homeOutputReports({
  sharing,
  cardStore,
  tasks,
  firstmate,
}: {
  sharing: ConstructorParameters<typeof OutputReports>[0];
  cardStore: Pick<CardStore, "get" | "past">;
  tasks: { archive: Pick<TaskService["archive"], "recordedSessions"> };
  firstmate: Pick<FirstmateAgent, "modelRef">;
}): OutputReports {
  return new OutputReports(sharing, {
    card: (cardId) => cardStore.get(cardId) ?? cardStore.past(cardId) ?? null,
    taskProvider: (taskId) => newestProvider(tasks.archive.recordedSessions(taskId)),
    firstmateProvider: () => firstmate.modelRef()?.provider ?? null,
  });
}
