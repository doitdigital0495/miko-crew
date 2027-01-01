import type { AppPaths } from "../paths";
import { TaskService } from "../tasks/taskService";
import { cleanSetAsideStores } from "./setAsideTasks";

/** Cleans what closed tasks set aside, each start, reading closed from the record. */
export function cleanSetAsideStoresAtStart(
  paths: Pick<AppPaths, "userData">,
  tasks: Pick<TaskService, "get">,
): Promise<void> {
  return cleanSetAsideStores(
    paths.userData,
    (id) => {
      const record = tasks.get(id);
      return record !== undefined && TaskService.isClosed(record);
    },
    (line) => console.warn(`[infinitary] ${line}`),
  );
}
