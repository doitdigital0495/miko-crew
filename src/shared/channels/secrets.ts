import { z } from "zod";
import { secretBringInputSchema, secretBringSchema } from "../secretBring";
import { sealSetupSchema, sealStateSchema } from "../secretSeal";
import {
  pairedCopyAnswerSchema,
  pairedCopyInputSchema,
  secretActionSchema,
  secretApprovalsInputSchema,
  secretApprovalsSchema,
  secretDecisionInputSchema,
  secretDecisionSchema,
  secretEnrollConfirmInputSchema,
  secretEnrollConfirmSchema,
  secretEnrollInputSchema,
  secretEntryInputSchema,
  secretKeepInputSchema,
  secretKeepSchema,
  secretLinkInputSchema,
  secretRehearsalInputSchema,
  secretRehearsalSchema,
  secretsViewSchema,
} from "../secrets";
import type { ChannelDeclaration } from "./common";

/** A Linux start that found the store locked. The id lasts for that start, not for each read. */
const restartLockSchema = z.object({
  id: z.string(),
  computer: z.string(),
  takesPassword: z.boolean(),
  seal: sealStateSchema.optional(),
  setup: sealSetupSchema.optional(),
});
export type RestartLock = z.infer<typeof restartLockSchema>;

/**
 * Secrets requests. Settings -> Secrets reaches every window that controls the
 * first mate (`secrets-from-a-view.md`); `SecretsSettings` checks which window
 * asked for each action, and a use's rehearsal stays on the home.
 */
export const secretsChannels = {
  // Pairing lets a device read approvals, not grant them (docs/secrets.md, "Remote decisions").
  "miko:secrets:approvals": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([secretApprovalsInputSchema]),
    response: secretApprovalsSchema,
  },
  "miko:secrets:enroll": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([secretEnrollInputSchema]),
    response: secretApprovalsSchema,
  },
  /**
   * Setting up an approving device confirmed on a computer that controls the
   * first mate. Only the asking program spends the pass, with a signature
   * over the proposed authority whenever the home sends a challenge.
   */
  "miko:secrets:enroll-confirm": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([secretEnrollConfirmInputSchema]),
    response: secretEnrollConfirmSchema,
  },
  "miko:secrets:decide": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([secretDecisionInputSchema]),
    response: secretDecisionSchema,
  },
  // Keep on an agent's ask card (docs/secrets.md, "Asking to keep a secret"): the
  // window that shows it, here, on another Mac or on the phone, sends the typed
  // values with the card's one-time pass. It adds or replaces only what the
  // card asked for, and never reads a value back.
  "miko:secrets:keep": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([secretKeepInputSchema]),
    response: secretKeepSchema,
  },
  // Bring into Secrets on a bring card (docs/secrets.md, "Bringing secrets from
  // another tool"): the window that shows it sends the card's one-time pass and
  // the ids of the ticked rows, never a value. Miko Crew runs or reads the
  // source itself, inside the core, and keeps only the ticked rows.
  "miko:secrets:bring": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([secretBringInputSchema]),
    response: secretBringSchema,
  },
  // Whether this build keeps protected storage at all: a build without it offers no Secrets
  // tab (docs/secrets.md, "A build without protected storage"). Where it is offered, crewOff
  // (`secrets-crew-off-shown.md`) is `secretsCrewOff` of the view, read without the view: it
  // opens Secrets with no dialog and keeps no store that reads locked or unavailable.
  "miko:secrets:shown": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.object({
      shown: z.boolean(),
      crewOff: z.boolean().optional(),
      restartLock: restartLockSchema.optional(),
    }),
  },
  "miko:secrets:view": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: secretsViewSchema,
  },
  "miko:secrets:entry": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([secretEntryInputSchema]),
    response: secretsViewSchema,
  },
  "miko:secrets:link": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([secretLinkInputSchema]),
    response: secretsViewSchema,
  },
  // The only value-bearing reply; never served to renderer IPC or command callers.
  "miko:secrets:paired-copy": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([pairedCopyInputSchema]),
    response: pairedCopyAnswerSchema,
  },
  "miko:secrets:action": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([secretActionSchema]),
    response: secretsViewSchema,
  },
  "miko:secrets:rehearse": {
    effect: "read",
    surface: "core",
    reach: "home",
    request: z.tuple([secretRehearsalInputSchema]),
    response: secretRehearsalSchema,
  },
  "miko:secrets:history": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.string().nullable(),
  },
  "miko:secrets:export": {
    effect: "change",
    surface: "host",
    request: z.tuple([]),
    response: z.object({ saved: z.boolean() }),
  },
} as const satisfies Record<string, ChannelDeclaration>;
