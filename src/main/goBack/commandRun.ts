import { goBack, goBackPlan } from "@core/storage/recordGoBack";
import { app } from "electron";
import type { CommandAnswer } from "../reset/command";
import { answerGoBackCommand } from "./command";

/** `<app> go-back` on the folder `run` would open, holding that folder's own lock (./command.ts). */
export function runGoBackCommand(
  words: readonly string[],
  dataDir: string,
): Promise<CommandAnswer> {
  return answerGoBackCommand(words, {
    holdFolder: () => {
      app.setPath("userData", dataDir);
      return app.requestSingleInstanceLock();
    },
    releaseFolder: () => app.releaseSingleInstanceLock(),
    plan: () => goBackPlan(dataDir),
    goBack: () => goBack(dataDir),
  });
}
