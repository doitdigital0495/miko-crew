import { type DeviceView, deviceLabel } from "@shared/devices";
import { KEEP_BOTH } from "@shared/firstMateRoles";
import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import {
  ADDRESSES,
  AIR,
  button,
  gone,
  LISTED_AT,
  openDevices,
  selectDevice,
  shown,
} from "./devicesTab";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * The Ready list's one choice (docs/devices.md, "The Ready list"): unticked,
 * so a move changes Start at login there only when the person ticks it,
 * changed by Space, and left out for a computer that cannot set it.
 */

const MINI: DeviceView = {
  id: "mini",
  kind: "work",
  name: "Mac mini",
  pairedAt: LISTED_AT - 7_200_000,
  inReach: true,
  seenAt: LISTED_AT,
  connectedAt: LISTED_AT - 600_000,
  tasks: 0,
  runs: [],
  abilities: { control: { on: false, fixed: "joined-before" }, work: { on: true } },
};

test("Start the first mate when that computer signs in is unticked, and Move now carries it only when ticked", async () => {
  const bridge = fakeBridge(freshHome());
  bridge.answer("miko:devices:list", [AIR, MINI]);
  bridge.answer("miko:devices:addresses", ADDRESSES);
  bridge.answer("miko:devices:sign-ins", []);
  bridge.answer("miko:devices:nearby", { state: "off", user: null, macs: [] });
  const label = deviceLabel(MINI);
  const ready = { deviceId: "mini", name: label, gaps: [] };
  bridge.answer("miko:home-move:ready", { ...ready, canStartAtLogin: true });
  bridge.answer("miko:home-move:start", { ok: true, text: "Moving." });
  await openSize();
  await openWindow(bridge);
  await openDevices();
  await selectDevice("mini");
  const openList = async () => {
    await userEvent.click(
      await shown('[data-device-abilities="mini"] [data-ability="runs"] [role="switch"]'),
    );
    const aside = await shown('[data-home-move="mini"]');
    await expect.poll(() => button(aside, m.settingsDevicesMoveNow()).disabled).toBe(false);
    return aside;
  };

  // Section: unticked as the list opens, with the focus on Not now, so Enter never moves.
  const aside = await openList();
  const choice = aside.querySelector('input[type="checkbox"]') as HTMLInputElement;
  expect(choice.labels?.[0]?.textContent).toBe(`Start the first mate when ${label} signs in`);
  expect(choice.checked).toBe(false);
  expect((document.activeElement as HTMLElement | null)?.innerText.trim()).toBe(
    m.settingsDevicesMoveNotNow(),
  );
  // Untouched, the move says nothing of Start at login, so that computer keeps its own.
  await userEvent.click(button(aside, m.settingsDevicesMoveNow()));
  await expect.poll(() => bridge.requests("miko:home-move:start")).toEqual([["mini", KEEP_BOTH]]);

  // Section: Space on the choice, the stop before Move now, ticks it.
  button(aside, m.settingsDevicesMoveNow()).focus();
  await userEvent.tab({ shift: true });
  expect(document.activeElement).toBe(choice);
  await userEvent.keyboard(" ");
  expect(choice.checked).toBe(true);
  await userEvent.click(button(aside, m.settingsDevicesMoveNow()));
  await expect
    .poll(() => bridge.requests("miko:home-move:start").at(1))
    .toEqual(["mini", KEEP_BOTH, null, true]);

  // Section: a computer that cannot set it is offered no choice, and the move carries none.
  await userEvent.click(button(aside, m.settingsDevicesMoveNotNow()));
  await gone('[data-home-move="mini"]');
  bridge.answer("miko:home-move:ready", ready);
  const without = await openList();
  expect(without.querySelector('input[type="checkbox"]')).toBeNull();
  await userEvent.click(button(without, m.settingsDevicesMoveNow()));
  await expect
    .poll(() => bridge.requests("miko:home-move:start").at(2))
    .toEqual(["mini", KEEP_BOTH]);
});
