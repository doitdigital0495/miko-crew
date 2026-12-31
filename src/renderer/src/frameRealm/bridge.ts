import { NEWEST_FIRST, type Spelling } from "@shared/codeNames";
import type { FrameBridgeApi } from "@shared/plugins/bridge";

/**
 * The frame realm's one way to the host (one plugin vehicle, Phase A item
 * 4): the bridge the panel document installs as `window.miko` before any
 * module runs. Everything a panel reaches - its reads, its store slice, the
 * theme - goes through it, and the host checks every request against what
 * the mount was granted; nothing in this realm can reach the app's window,
 * its IPC or another panel.
 *
 * The document is not always this build's: a phone or a window of an older
 * version writes it and runs this library in it, so the bridge is read in
 * every spelling (`@shared/codeNames`).
 */
export function frameBridge(target: object = globalThis): FrameBridgeApi {
  const installed = target as Partial<Record<Spelling, FrameBridgeApi>>;
  const api = NEWEST_FIRST.map((spelling) => installed[spelling]).find(Boolean);
  if (!api) throw new Error("the frame realm runs only inside a panel document, beside its bridge");
  return api;
}
