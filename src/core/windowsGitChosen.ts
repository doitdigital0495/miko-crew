import type { WindowsGit } from "./windowsGit";

// Apart from the lookup (./windowsGit.ts), whose git runs reach the worded messages: the silence
// guard's process reads `hostEnv`, and may hold none of them (docs/i18n/bundles-without-the-table.md).

let chosen: WindowsGit | undefined;

/**
 * The Git this run uses, set once before the window opens. Its `cmd` folder
 * joins the children's search path (`hostEnv.ts`) and its Git Bash runs
 * the crew's commands (`pi/windowsBash.ts`).
 */
export function configureWindowsGit(git: WindowsGit | undefined): void {
  chosen = git;
}

export function windowsGit(): WindowsGit | undefined {
  return chosen;
}
