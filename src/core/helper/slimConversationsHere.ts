import { SLIM_CONVERSATIONS_ORDER, slimConversationsOrders } from "@shared/conversationLimit";
import { slimTask } from "../tasks/conversationLimit";
import type { PlacedTasks } from "./placedTasks";

/**
 * This computer's copies of the conversations its home slimmed
 * (`miko:computer:slim-conversations`): the home chooses the tasks, by its
 * own limit and what open work builds on, and one not closed here is left.
 */
export function slimConversationsHere(
  tasks: Pick<PlacedTasks, "closed" | "folders" | "list">,
  log: (line: string) => void,
): (args: unknown) => Promise<{ ok: true }> {
  const asked = new Set<string>();
  let running: Promise<void> | undefined;
  const work = async () => {
    const here = new Set(tasks.list());
    for (const task of asked) {
      asked.delete(task);
      if (!here.has(task)) continue;
      const may = () => tasks.closed.closedAt(task) !== null;
      if (may()) await slimTask(tasks.folders(task).sessions, may, log);
    }
  };
  return async (args) => {
    const [request] = slimConversationsOrders[SLIM_CONVERSATIONS_ORDER].request.parse(args);
    for (const task of request.tasks) asked.add(task);
    if (running) return { ok: true };
    running = work()
      // i18n-exempt: a line in the computer's own log, read in English like its others
      .catch((error) => log(`could not slim conversations here: ${String(error)}`))
      .finally(() => {
        running = undefined;
      });
    return { ok: true };
  };
}
