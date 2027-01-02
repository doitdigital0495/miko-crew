import {
  type CoreInvokeChannel,
  type InvokeRequest,
  type InvokeResponse,
  parseInvokeRequest,
} from "@shared/ipc";
import type { BrowserViewer } from "../browser/browserViews";
import type { CoreServices } from "../coreServices";

// i18n-exempt: a refusal only a hand-made call meets; a paired browser's own page names it
const BROWSER_FRAMES_ONLY = "Only a paired browser draws the first mate's frames through its door.";

type FrameChannel = "miko:browsers:frame-mount" | "miko:browsers:frame-unmount";

// i18n-exempt: a refusal only a hand-made call meets; a paired browser's own page asks it
const BROWSER_PUSH_ONLY = "Only a paired browser asks for its own notifications.";

type PushChannel = "miko:browsers:push-key" | "miko:browsers:push";

type PairedBrowserHandlers = {
  [C in Extract<
    CoreInvokeChannel,
    | "miko:browsers:list"
    | "miko:browsers:invite"
    | "miko:browsers:stop"
    | "miko:browsers:remove"
    | "miko:browsers:tailscale-certificate"
    | "miko:browsers:tailscale-permission"
    | "miko:browsers:any-device"
    | FrameChannel
    | PushChannel
  >]: (...args: InvokeRequest<C>) => InvokeResponse<C> | Promise<InvokeResponse<C>>;
};

/**
 * Settings -> Devices' browsers (docs/browser-door.md). A window or device
 * asking for frames or notifications is refused here: a paired browser asks
 * them on its own connection, which `answerBrowserFrames` and
 * `answerBrowserPush` answer.
 */
export function pairedBrowserHandlers(
  services: Pick<CoreServices, "pairedBrowsers">,
): PairedBrowserHandlers {
  const { pairedBrowsers } = services;
  const framesOnly = () => {
    throw new Error(BROWSER_FRAMES_ONLY);
  };
  const pushOnly = () => {
    throw new Error(BROWSER_PUSH_ONLY);
  };
  return {
    "miko:browsers:list": () => pairedBrowsers.view(),
    "miko:browsers:invite": () => pairedBrowsers.invite(),
    "miko:browsers:stop": (handle) => {
      pairedBrowsers.pairing.stop(handle);
      return { ok: true as const };
    },
    "miko:browsers:remove": (id) => {
      pairedBrowsers.pairing.remove(id);
      return { ok: true as const };
    },
    "miko:browsers:tailscale-certificate": () => pairedBrowsers.fetchTailscaleCertificate(),
    "miko:browsers:tailscale-permission": async () => ({
      page: await pairedBrowsers.tailscalePermissionPage(),
    }),
    "miko:browsers:any-device": (asked) => pairedBrowsers.setAnyDevice(asked),
    "miko:browsers:frame-mount": framesOnly,
    "miko:browsers:frame-unmount": framesOnly,
    "miko:browsers:push-key": pushOnly,
    "miko:browsers:push": pushOnly,
  };
}

/**
 * A paired browser's frames, asked on its own connection: a window or
 * device that is no paired browser is refused, and a browser's mounts go
 * when its connection does.
 */
export async function answerBrowserFrames(
  services: Pick<CoreServices, "pairedBrowsers">,
  channel: FrameChannel,
  rawArgs: unknown,
  viewer: BrowserViewer,
): Promise<unknown> {
  const browserId = viewer.browser;
  const frames = browserId ? services.pairedBrowsers.framesFor(browserId) : null;
  if (!browserId || !frames) throw new Error(BROWSER_FRAMES_ONLY);
  if (channel === "miko:browsers:frame-unmount") {
    const [mountId] = parseInvokeRequest("miko:browsers:frame-unmount", rawArgs);
    frames.unmount(browserId, mountId);
    return { ok: true };
  }
  const [request] = parseInvokeRequest("miko:browsers:frame-mount", rawArgs);
  const answer = await frames.mount(browserId, request);
  if ("mountId" in answer) {
    const { mountId } = answer;
    viewer.onGone(() => frames.unmount(browserId, mountId));
  }
  return answer;
}

/** A paired browser's notifications, asked on its own connection, so no browser subscribes for another. */
export async function answerBrowserPush(
  services: Pick<CoreServices, "pairedBrowsers">,
  channel: PushChannel,
  rawArgs: unknown,
  viewer: BrowserViewer,
): Promise<unknown> {
  const browserId = viewer.browser;
  const { pairing, pushes } = services.pairedBrowsers;
  if (!browserId || !pairing.holds(browserId)) throw new Error(BROWSER_PUSH_ONLY);
  if (channel === "miko:browsers:push-key") {
    parseInvokeRequest("miko:browsers:push-key", rawArgs);
    return { key: await pushes.publicKey() } satisfies InvokeResponse<"miko:browsers:push-key">;
  }
  const [subscription] = parseInvokeRequest("miko:browsers:push", rawArgs);
  return pushes.set(browserId, subscription);
}
