import type { KeptWriteHand } from "../orchestrator/keptWriteThrough";
import type { IntegrationsService } from "./service";

/**
 * Off in Miko Crew: a kept github_write goes only on its own send-this-write
 * card or a yes named for it. Turned on, a yes on the connection's write
 * action (Always allow, a group rule, Allow for this task) sends it too.
 */
export const KEPT_WRITES_USE_CONNECTION: boolean = false;

/**
 * Where the gateway sends a task's kept github_write (docs/forge.md, "A
 * write that asks"): the write action of the connection whose sign-in
 * would send it, called as the task, so the same write gets the same
 * answer through github_write and through the integrations call. A task
 * whose computer does not take a reason (`github-write-reason.md`) keeps
 * today's ask. `useConnection` is `KEPT_WRITES_USE_CONNECTION` in the app; only
 * a test passes another. The audit line of a write sent on a yes in words
 * names the connection either way: it records the send and sends nothing.
 */
export function keptWriteHand(
  integrations: Pick<
    IntegrationsService,
    "call" | "connectionSending" | "auditWords" | "crewMode" | "reviewWrite"
  >,
  takesReason: (taskId: string) => boolean,
  useConnection: boolean = KEPT_WRITES_USE_CONNECTION,
): KeptWriteHand {
  const sending = (taskId: string, signIn: string) =>
    takesReason(taskId) ? integrations.connectionSending(signIn) : undefined;
  return {
    connection: (taskId, signIn) => (useConnection ? sending(taskId, signIn) : undefined),
    audited: sending,
    ask: async (taskId, connection, input, reason, standing, reviewed) => {
      const answer = await integrations.call(
        { kind: "task", taskId },
        connection,
        "write",
        input,
        reason,
        standing,
        reviewed,
      );
      return {
        text: answer.text,
        ...(answer.refused ? { refused: answer.refused } : {}),
        ...(answer.asking ? { asking: true } : {}),
      };
    },
    mode: (taskId) => integrations.crewMode(taskId),
    review: (taskId, call) => integrations.reviewWrite(taskId, call),
    sentOnWords: (taskId, connection, input, outcome) =>
      integrations.auditWords(taskId, connection, input, outcome),
  };
}
