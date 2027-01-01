import type { TaskRecord } from "../storage/taskRecords";

/** Every branch the project's tasks have or were given at their start. */
export function taskBranchesOf(
  tasks: readonly Pick<TaskRecord, "repoId" | "branch" | "shape">[],
  repoId: string,
): string[] {
  return tasks
    .filter((task) => task.repoId === repoId)
    .flatMap((task) => [task.branch, task.shape?.branch].filter((branch) => !!branch) as string[]);
}
