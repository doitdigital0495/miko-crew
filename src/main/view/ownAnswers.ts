/**
 * The channels a window answers on this computer instead of asking the first mate it shows:
 * this computer's own look and its own installed app. They sit apart from `ViewBackend` because
 * the window beside this computer's own first mate answers its own app the same way.
 */
import type { UpdateChecker } from "@core/update/updateChecker";
import { HERE } from "@shared/deviceNames";
import { type CoreInvokeChannel, parseInvokeRequest } from "@shared/ipc";
import type { ViewLook } from "./viewLook";

/** Channels answered from this Mac's own look. */
export const OWN_LOOK = new Set<CoreInvokeChannel>([
  "miko:shell:preferences",
  "miko:settings:appearance:get",
  "miko:settings:appearance:set",
  "miko:settings:layout:get",
  "miko:settings:layout:set",
]);

/**
 * What a window beside this computer's own first mate asks of that first mate
 * while it shows another: its look, and the list of own styles and themes
 * that look shows, so Remove acts on the list Settings lists
 * (docs/view.md, "Several first mates").
 */
export const WINDOW_LOOK = new Set<CoreInvokeChannel>([
  ...OWN_LOOK,
  "miko:settings:own-list:get",
  "miko:settings:own-list:remove",
]);

/** Channels about the app installed on this Mac: its update notice and release page. */
export const OWN_APP = new Set<CoreInvokeChannel>([
  "miko:update:status",
  "miko:update:check",
  "miko:update:channel",
  "miko:update:open-release",
  "miko:update:install",
  "miko:update:later",
  "miko:update:password-free-off",
]);

export function answerOwnLook(
  look: ViewLook,
  channel: CoreInvokeChannel,
  rawArgs: unknown[],
): unknown {
  switch (channel) {
    case "miko:shell:preferences":
      return look.get();
    case "miko:settings:appearance:get":
      return look.get().appearance;
    case "miko:settings:layout:get":
      return look.get().layout;
    case "miko:settings:appearance:set": {
      const [appearance] = parseInvokeRequest("miko:settings:appearance:set", rawArgs);
      return look.setAppearance(appearance);
    }
    case "miko:settings:layout:set": {
      const [layout] = parseInvokeRequest("miko:settings:layout:set", rawArgs);
      return look.setLayout(layout);
    }
    default:
      throw new Error(`${channel} is not ${HERE.this}'s own.`);
  }
}

export async function answerOwnApp(
  updates: UpdateChecker,
  channel: CoreInvokeChannel,
  rawArgs: unknown[],
): Promise<unknown> {
  switch (channel) {
    case "miko:update:channel": {
      const [next] = parseInvokeRequest("miko:update:channel", rawArgs);
      if (!updates.setChannel)
        throw new Error("This installation does not support changing its update channel here.");
      return updates.setChannel(next);
    }
    case "miko:update:status":
      return updates.getStatus();
    case "miko:update:check":
      return updates.checkNow();
    case "miko:update:open-release":
      await updates.openReleasePage();
      return { ok: true };
    case "miko:update:install": {
      // An Update now from an older view waits as Update does: the checker reads only the yes to
      // updates with no password, which this computer's own window alone gives.
      const [options] = parseInvokeRequest("miko:update:install", rawArgs);
      return updates.install(options);
    }
    case "miko:update:later":
      return updates.later?.() ?? updates.getStatus();
    case "miko:update:password-free-off":
      return updates.passwordFreeOff?.() ?? updates.getStatus();
    default:
      throw new Error(`${channel} is not ${HERE.this}'s own.`);
  }
}
