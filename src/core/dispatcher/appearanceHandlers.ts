import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { ownThemesRead } from "@shared/ownColorThemes";
import type { CoreServices } from "../coreServices";

type AppearanceHandlers = {
  [C in Extract<
    CoreInvokeChannel,
    | "miko:settings:appearance:get"
    | "miko:settings:own-themes:get"
    | "miko:settings:appearance:set"
    | "miko:settings:own-list:get"
    | "miko:settings:own-list:set"
    | "miko:settings:own-list:remove"
    | "miko:settings:own-list:join"
  >]: (...args: InvokeRequest<C>) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/**
 * The look, the own themes worked out from it (docs/themes.md), and the
 * person's own styles and themes as one list every window shows. Every
 * preference write goes through the one writer, which pushes the whole value
 * back as `miko:shell:preferences` (talk-to-personalize Step 1).
 */
export function appearanceHandlers(services: CoreServices): AppearanceHandlers {
  return {
    "miko:settings:appearance:get": () => services.settings.getAppearance(),
    "miko:settings:own-themes:get": () => ownThemesRead(services.settings.getAppearance()),
    "miko:settings:appearance:set": (appearance) => services.preferences.setAppearance(appearance),
    "miko:settings:own-list:get": () => services.preferences.ownList(),
    "miko:settings:own-list:set": (change) => services.preferences.setOwnList(change),
    "miko:settings:own-list:remove": (removal) => services.preferences.removeOwn(removal),
    "miko:settings:own-list:join": (joining) => services.preferences.joinOwnList(joining),
  };
}
