import type { GoBackPlan, WentBack } from "@core/storage/recordGoBack";
import { RecordCopyError } from "@core/storage/savedDataCompatibility";
import { fileSizeWords } from "@shared/attachments";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { CommandAnswer } from "../reset/command";
import { commandWords } from "../workCommand";

/**
 * `<app> go-back` (docs/saved-data/before-update-copy.md, "Going back"): puts
 * back the copy of the saved record kept before the last update, for a person
 * about to install the previous version again. By itself it only says what
 * that would do; `go-back yes` does it. It refuses while Miko Crew runs on
 * the folder.
 */
export function goBackCommand(argv: readonly string[], defaultApp: boolean): string[] | null {
  const words = commandWords(argv, defaultApp);
  return words?.[0] === "go-back" ? words.slice(1) : null;
}

// i18n-exempt: the command's own words, typed as they are
export const GO_BACK_USAGE = "Usage: infinitary go-back [yes]";
// i18n-exempt: the command's own words, typed as they are
const GO_BACK_YES = "infinitary go-back yes";

/** What the command reaches, each a seam a test stands in. */
export type GoBackSeams = {
  /** Takes the folder's own lock; false while Miko Crew runs on it. */
  holdFolder: () => boolean;
  releaseFolder: () => void;
  plan: () => Promise<GoBackPlan>;
  goBack: () => Promise<WentBack>;
};

export async function answerGoBackCommand(
  words: readonly string[],
  seams: GoBackSeams,
): Promise<CommandAnswer> {
  const refuse = (line: string, code = 1): CommandAnswer => ({ code, out: "", error: `${line}\n` });
  const sure = words.length === 1 && words[0] === "yes";
  if (words.length > 0 && !sure) return refuse(GO_BACK_USAGE, 2);
  if (!seams.holdFolder()) return refuse(m.recordGoBackRunning());
  try {
    if (!sure) {
      const plan = await seams.plan();
      if (plan.kind !== "ready") return refuse(notDone(plan.kind));
      const date = formatDateTime(new Date(plan.copy.madeAt));
      return {
        code: 0,
        out: `${m.recordGoBackPlan({ date })}\n${m.recordGoBackConfirm({ command: GO_BACK_YES })}\n`,
        error: "",
      };
    }
    const went = await seams.goBack();
    if (went.kind !== "done") return refuse(notDone(went.kind));
    const date = formatDateTime(new Date(went.madeAt));
    return { code: 0, out: `${m.recordGoBackDone({ date, folder: went.newer })}\n`, error: "" };
  } catch (error) {
    if (error instanceof RecordCopyError && error.room)
      return refuse(
        m.recordCopyNoRoom({
          needed: fileSizeWords(error.room.needed),
          free: fileSizeWords(error.room.free),
        }),
      );
    return refuse(`${m.recordGoBackUnfinished()}\n${String(error)}`);
  } finally {
    seams.releaseFolder();
  }
}

function notDone(kind: "none" | "already" | "damaged"): string {
  if (kind === "none") return m.recordGoBackNone();
  return kind === "already" ? m.recordGoBackAlready() : m.recordGoBackDamaged();
}
