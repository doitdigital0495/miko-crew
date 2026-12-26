import type { DeviceInvite, DeviceInviteRequest, DeviceView } from "@shared/devices";
import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { ADDRESSES, AIR, openDevices, refusedAs, shown } from "./devicesTab";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * The first mate's Connect your phone card in Settings -> Devices
 * (docs/devices.md, "Asking the first mate"; docs/ios.md, "Joining and
 * trust"): its click opens the phone panel by + A phone's rule, so a first
 * phone gets the app before any link exists and a listed phone goes straight
 * to Join, which makes the link.
 */

const PHONE: DeviceView = { ...AIR, id: "pocket", name: "Pocket phone", system: "ios" };
const LINK = `infinitary://join?as=mac&at=192.168.1.20%3A47623&key=${"K".repeat(43)}&code=${"1".repeat(43)}`;

async function arrive() {
  useShellStore.setState({ pendingDeviceArrival: { make: "phone" } });
  await expect.poll(() => useShellStore.getState().pendingDeviceArrival).toBeNull();
}

test("the phone card opens at Get the app unless a phone is listed, and only Join makes a link", async () => {
  const bridge = fakeBridge(freshHome());
  const list: { listed: DeviceView[]; refuse: boolean } = { listed: [], refuse: false };
  bridge.answer("miko:devices:list", () => {
    if (list.refuse) throw refusedAs("miko:devices:list", "unavailable");
    return list.listed;
  });
  bridge.answer("miko:devices:addresses", ADDRESSES);
  bridge.answer("miko:devices:sign-ins", []);
  bridge.answer("miko:devices:nearby", { state: "off", user: null, macs: [] });
  bridge.answer("miko:devices:stop", { ok: true });
  bridge.answer(
    "miko:devices:invite",
    (request: DeviceInviteRequest): DeviceInvite => ({
      id: "link-1",
      link: LINK,
      kind: request.kind,
      expiresAt: Date.now() + 30 * 60_000,
    }),
  );
  const invites = () => bridge.requests("miko:devices:invite");
  await openSize();
  await openWindow(bridge);
  await openDevices();

  // Section: with no phone listed, it opens at Get the app and makes no link.
  {
    await arrive();
    const panel = await shown('[data-panel-state="app"]');
    expect(panel.querySelector("[data-phone-code]")?.getAttribute("aria-label")).toBe(
      m.settingsDevicesPhoneAppCodeLabel(),
    );
    expect(invites()).toEqual([]);
  }

  // Section: with a phone listed, it opens at Join with one phone link.
  {
    list.listed = [PHONE];
    await arrive();
    const panel = await shown('[data-panel-state="open"]');
    expect(panel.querySelector("[data-device-link]")?.textContent).toBe(LINK);
    expect(invites()).toEqual([[{ kind: "mac", phone: true }]]);
  }

  // Section: when the list cannot be read, it opens at Get the app, makes no
  // link and stops the one it showed.
  list.refuse = true;
  await arrive();
  await shown('[data-panel-state="app"]');
  expect(invites()).toHaveLength(1);
  await expect.poll(() => bridge.requests("miko:devices:stop")).toEqual([["link-1"]]);
});
