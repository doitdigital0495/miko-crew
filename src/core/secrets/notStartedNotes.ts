import { FIRSTMATE_CARD_META } from "@shared/cards";
import {
  SECRET_APPROVAL_CARD_WORDS,
  SECRET_CUT_OFF_CARD,
  SECRET_NOT_STARTED_CARD,
} from "@shared/secrets";
import { secretNotStartedBody } from "./approvalCard";
import type { HistoryItem } from "./journal";
import type { SecretPresses } from "./presses";
import type { ProtectedSecrets } from "./protected";
import { intentTask } from "./requesters";
import type { SecretRequests, UseReceipt } from "./requests";
import type { SecretsSettingsOptions } from "./settings";
import { savedIdentities } from "./settingsUseView";

type Owner = { protected: ProtectedSecrets; requests: SecretRequests };

/** Whether the person allowed this very use, here or from a device; a saved rule or a task's allowance is no press. */
const allowedByPerson = (item: HistoryItem): boolean =>
  item.approval === "local" || item.approval === "remote";

/** The notes on allowed uses that can no longer start (docs/secrets.md, "An allowed use that never started"). */
export class SecretNotStartedNotes {
  constructor(
    private readonly presses: SecretPresses,
    private readonly options: Pick<SecretsSettingsOptions, "raise" | "taskTitle">,
  ) {}

  /**
   * Allows Miko Crew closed on before their uses started, confirmed or not:
   * each card closed at the press, so one note says nothing ran and the uses
   * cannot start any more (docs/secrets.md, "An allowed use that never
   * started"). A device's Allow leaves no mark, only its approval in the
   * journal. The marks wait for a store that is locked now. A use that had
   * started ended `unknown` and gets no such note.
   */
  async tellCutOff(owner: Owner, open: (task: string) => boolean): Promise<void> {
    if (owner.protected.availability !== "available") return;
    const pressed = this.presses.cutOff();
    const cut = new Set(owner.protected.cutOff().map(({ receipt }) => receipt.request));
    if (pressed.length === 0 && cut.size === 0) return;
    const uses = owner.protected
      .history()
      .filter(
        (item) =>
          item.reconciled &&
          item.state === "invalidated" &&
          (pressed.includes(item.request) || (cut.has(item.request) && allowedByPerson(item))),
      );
    if (uses.length > 0) {
      const words = SECRET_APPROVAL_CARD_WORDS;
      const told = uses.every((item) => {
        const task = intentTask(item.intent);
        return task !== undefined && open(task);
      });
      await this.note(owner, uses, SECRET_CUT_OFF_CARD, words.cutOffTitle, [
        words.cutOffBody(uses.length),
        ...(told ? [words.notStartedAskAgain] : []),
      ]);
    }
    this.presses.told();
  }

  /**
   * An allowed use on a computer that runs work ended before its program
   * began, such as when that computer never collected its secrets: its card
   * closed at the press, so a note says it can no longer start
   * (docs/secrets.md, "An allowed use that never started"). `unknown` may
   * have run, so it never gets one.
   */
  async tellEnded(owner: Owner | undefined, receipt: UseReceipt, told: boolean): Promise<void> {
    const { request, state } = receipt;
    if (!owner || (state !== "unavailable" && state !== "invalidated" && state !== "cancelled"))
      return;
    const pressed = this.presses.has(request);
    const item = owner.protected.history().find((one) => one.request === request);
    if (!item?.computer || !(pressed || allowedByPerson(item))) return;
    const words = SECRET_APPROVAL_CARD_WORDS;
    await this.note(
      owner,
      [item],
      SECRET_NOT_STARTED_CARD,
      words.notStartedTitle,
      state === "invalidated"
        ? [words.changed]
        : [words.notStartedBody(item.computer), ...(told ? [words.notStartedAskAgain] : [])],
    );
  }

  /** One note on these uses, naming each. */
  private async note(
    owner: Owner,
    uses: readonly HistoryItem[],
    card: string,
    title: string,
    says: readonly string[],
  ): Promise<void> {
    const identities = await savedIdentities(owner);
    const tasks = uses.map((item) => intentTask(item.intent));
    const taskId = tasks.every((task) => task === tasks[0]) ? tasks[0] : undefined;
    this.options.raise(
      {
        id: `${card}${uses[0]?.request}`,
        title,
        body: secretNotStartedBody(says.join(" "), uses, identities),
        meta: (taskId && this.options.taskTitle?.(taskId)) ?? FIRSTMATE_CARD_META,
        ...(taskId ? { answeredBy: "crewmate" as const, taskId } : {}),
        actions: [],
      },
      { note: true },
    );
  }
}
