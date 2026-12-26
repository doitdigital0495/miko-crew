import { z } from "zod";
import { browserFileRequest } from "./browserFiles";
import { channelIn, OWN_SPELLING, type Spelling } from "./codeNames";

/** The window may be asked to manage dictation, never to open or record the microphone. */
export const WINDOW_DICTATION_CHANNELS = [
  "miko:settings:dictation:get",
  "miko:settings:dictation:set",
  "miko:voice:status",
  "miko:voice:ensure-model",
] as const;
export type WindowDictationChannel = (typeof WINDOW_DICTATION_CHANNELS)[number];

export function isWindowDictation(channel: string): channel is WindowDictationChannel {
  return WINDOW_DICTATION_CHANNELS.some((ask) => ask === channel);
}

/**
 * What the first mate asks of a window's own computer (docs/view.md, "What
 * the first mate asks of a window"): the look, the panels' layout,
 * dictation, the update and the key reminder are each computer's own, so a change the
 * captain asks for on a Mac that controls this one, or a key reminder on
 * any computer, is asked of that computer's window over its connection, and
 * the window answers it as its own Settings would.
 */
export const WINDOW_CHANNELS = [
  ...WINDOW_DICTATION_CHANNELS,
  "miko:settings:appearance:get",
  "miko:settings:appearance:set",
  "miko:settings:layout:get",
  "miko:settings:layout:set",
  "miko:update:status",
  "miko:update:check",
  "miko:update:channel",
  "miko:keyboard:reminders",
  "miko:keyboard:reminders:set",
  "miko:devices:local-tailscale:get",
  "miko:devices:local-tailscale:set",
  "miko:devices:local-tailscale:logout",
  "miko:devices:browser-files",
  "miko:devices:reach",
  "miko:devices:confirm-move",
  "miko:devices:secret-recovery",
] as const;
export type WindowChannel = (typeof WINDOW_CHANNELS)[number];

export function isWindowChannel(channel: string): channel is WindowChannel {
  return (WINDOW_CHANNELS as readonly string[]).includes(channel);
}

/** Channels that live only in a window's own program, answered directly by that window. */
export const WINDOW_ONLY_CHANNELS: ReadonlySet<string> = new Set([
  "miko:keyboard:reminders",
  "miko:keyboard:reminders:set",
  "miko:devices:local-tailscale:get",
  "miko:devices:local-tailscale:set",
  "miko:devices:local-tailscale:logout",
  "miko:devices:browser-files",
  "miko:devices:reach",
  "miko:devices:confirm-move",
  "miko:devices:secret-recovery",
]);

/** The live frame that carries one ask to the window of one computer. */
export const WINDOW_ASK_LIVE = "miko:view:ask";

export const windowAskSchema = z.strictObject({
  id: z.string().min(1).max(64),
  /** The window's own device id; every other window ignores the ask. */
  deviceId: z.string().min(1).max(64),
  channel: z.enum(WINDOW_CHANNELS),
  args: z.array(z.unknown()).max(4),
  /**
   * For a change to a shared value, every field this request sets, each
   * with its value as the first mate read it: the window sets only those, and
   * only while each still reads that value there or already the asked one.
   */
  changes: z
    .array(z.strictObject({ field: z.string().min(1).max(64), was: z.unknown().optional() }))
    .max(16)
    .optional(),
});
export type WindowAsk = z.infer<typeof windowAskSchema>;

export const windowAnswerSchema = z.discriminatedUnion("ok", [
  z.strictObject({
    ok: z.literal(true),
    result: z.unknown(),
    /** For a change with `changes`, the window's own value just before it. */
    before: z.unknown().optional(),
  }),
  z.strictObject({ ok: z.literal(false), message: z.string().min(1).max(400) }),
]);
export type WindowAnswer = z.infer<typeof windowAnswerSchema>;

/** An ask as it arrived, whose channel a first mate of an older version names in that version's spelling. */
export function readWindowAsk(payload: unknown) {
  return windowAskSchema.safeParse(askSpelled(payload, OWN_SPELLING));
}

/** An ask with the channel it names as a window that reads `spelling` knows it. */
export function askSpelled(payload: unknown, spelling: Spelling): unknown {
  if (typeof payload !== "object" || payload === null || !("channel" in payload)) return payload;
  const { channel } = payload;
  return typeof channel === "string"
    ? { ...payload, channel: channelIn(channel, spelling) }
    : payload;
}

/** How long the first mate waits for a window's answer before saying it did not come. */
export const WINDOW_ANSWER_WAIT_MS = 30_000;

/** The sender and the connection holding the reply must both give the person time to use the picker. */
export function windowAnswerWait(payload: unknown): number {
  const ask = windowAskSchema.safeParse(payload).data;
  if (
    ask?.channel === "miko:devices:browser-files" &&
    browserFileRequest.safeParse(ask.args[0]).data?.kind === "choose"
  )
    return 5 * 60_000;
  return WINDOW_ANSWER_WAIT_MS;
}

// i18n-exempt: the first mate's tool answers, served to a model, never shown
export const WINDOW_ASK_WORDS = {
  noWindow: (name: string) =>
    `Miko Crew's window on ${name} is not connected now, or is from before it could be asked this. Open it there, then ask again.`,
  noAnswer: (name: string) =>
    `Miko Crew's window on ${name} was asked but did not answer in time, so it may or may not have made the change. Look at its Settings before asking again.`,
  badAnswer: (name: string) =>
    `Miko Crew's window on ${name} answered in a way this computer does not read, so it may or may not have made the change. Look at its Settings before asking again.`,
  notAsked: "That is not something the first mate asks of a window.",
  changedThere: (fields: readonly string[]) =>
    `This changed in this computer's own Settings since the first mate read it (${fields.join(", ")}), so nothing was changed. Read it again, then ask again.`,
} as const;

/** The read that answers a shared value's whole, for a window changing only some of its fields. */
export const WINDOW_VALUE_OF: Partial<Record<WindowChannel, WindowChannel>> = {
  "miko:settings:appearance:set": "miko:settings:appearance:get",
  "miko:settings:layout:set": "miko:settings:layout:get",
  "miko:settings:dictation:set": "miko:settings:dictation:get",
};
