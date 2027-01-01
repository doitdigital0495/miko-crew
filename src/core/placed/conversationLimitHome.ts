import { SLIM_CONVERSATIONS_CHANGE, SLIM_CONVERSATIONS_ORDER } from "@shared/conversationLimit";
import type { DeviceView } from "@shared/devices";
import type { FmEvent } from "@shared/events";
import { said, saidLine } from "@shared/i18n/said";
import { contractChange, listsChange } from "../connection/contractChanges";
import type { TypedWake } from "../orchestrator/wakes";
import { CONVERSATIONS_LIMIT_BYTES } from "../tasks/conversationLimit";
import type { WorkDevices } from "./workDevices";

const GIB = 1024 ** 3;
const SLIMS = contractChange(SLIM_CONVERSATIONS_CHANGE);
/** The first mate is told again only once the conversations grew this much further. */
const TOLD_AGAIN_BYTES = 5 * GIB;

/** What the home does outside its own folders when it slims, or cannot slim enough. */
export function conversationLimitHome({
  work,
  devices,
  notify,
  broadcast,
  log,
}: {
  work: Pick<WorkDevices, "ask" | "inReach" | "version">;
  devices: () => readonly Pick<DeviceView, "id">[];
  /** Queues a first mate wake once for its `once` name. */
  notify: (wake: TypedWake) => unknown;
  broadcast: (event: FmEvent) => void;
  log: (line: string) => void;
}): { over: (bytes: number) => void; slimmed: (taskIds: string[]) => Promise<void> } {
  let shown: number | undefined;
  return {
    over: (bytes) => {
      const gigabytes = Math.ceil(bytes / GIB);
      if (shown !== gigabytes) {
        shown = gigabytes;
        broadcast({
          type: "firstmate_note",
          ...saidLine(said("feedConversationsOverLimit", { size: String(gigabytes) })),
          tone: "warn",
        });
      }
      notify({
        once: `conversations-over-limit:${Math.floor(bytes / TOLD_AGAIN_BYTES)}`,
        facts: {
          kind: "conversations-over-limit",
          gigabytes,
          limitGigabytes: CONVERSATIONS_LIMIT_BYTES / GIB,
        },
      });
    },
    slimmed: async (tasks) => {
      const there = devices().filter(
        ({ id }) => work.inReach(id) && listsChange(work.version(id)?.changes, SLIMS),
      );
      await Promise.all(
        there.map(({ id }) =>
          work.ask(id, SLIM_CONVERSATIONS_ORDER, [{ tasks }]).catch((error: unknown) =>
            // i18n-exempt: a line in the computer's own log, read in English like its others
            log(`could not ask ${id} to slim its copies: ${String(error)}`),
          ),
        ),
      );
    },
  };
}
