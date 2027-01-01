import { z } from "zod";

/** The contract change a computer lists once it answers the order. */
export const SLIM_CONVERSATIONS_CHANGE = "slim-conversations";

/**
 * The order the home sends a computer that runs work after it slimmed closed
 * tasks' conversations (`slim-conversations.md`; docs/task-retention.md, "The
 * limit on packed conversations"): slim that computer's own copies of these
 * tasks. It answers at once and works on after.
 */
export const SLIM_CONVERSATIONS_ORDER = "miko:computer:slim-conversations";
export const slimConversationsOrders = {
  [SLIM_CONVERSATIONS_ORDER]: {
    effect: "change",
    request: z.tuple([
      // A task id names a folder there, so it is one plain name.
      z.object({ tasks: z.array(z.string().regex(/^[\w-]{1,128}$/)) }),
    ]),
    response: z.object({ ok: z.literal(true) }),
  },
} as const;
