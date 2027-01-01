import * as m from "@shared/i18n/messages.generated";
import { GET_APP_PAGE } from "@shared/sitePages";
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { PhoneGetApp } from "../../src/renderer/src/settings/DevicesLinks";
import { PhoneCode } from "../../src/renderer/src/settings/PhoneCode";
import "../../src/renderer/src/design/styles.css";
import "../../src/renderer/src/settings/devices.css";

/**
 * Get the app on the phone panel (design skill components/devices/PhoneView):
 * INF-10738, the captain's ask for one code whose page on the website sends
 * each phone to its own store, since two codes side by side are easy to scan
 * the wrong one of. `linkCommand.test.ts` owns the page's address.
 *
 * A phone app reads a store's code scanned inside it as a damaged link, so the
 * panel sends a phone with the app on to I have the app.
 */

const HAVE_APP = "If Miko Crew is already on your phone, press I have the app.";

function sayLines(mount: HTMLElement) {
  return [...mount.querySelectorAll(".fm-devices-panel-say")].map((say) => say.textContent);
}

function draw(shown: ReactElement) {
  const mount = document.createElement("div");
  mount.style.width = "900px";
  document.body.append(mount);
  const root = createRoot(mount);
  act(() => root.render(shown));
  return {
    mount,
    close: () => {
      act(() => root.unmount());
      mount.remove();
    },
  };
}

const squares = (mount: HTMLElement) =>
  [...mount.querySelectorAll("[data-phone-code] path")].map((path) => path.getAttribute("d"));

test("Get the app shows one code, for the page that sends each phone to its own store", () => {
  const panel = draw(<PhoneGetApp />);
  const page = draw(<PhoneCode link={GET_APP_PAGE} />);
  try {
    expect(sayLines(panel.mount)).toEqual([
      "Scan this code with your phone’s camera to get Miko Crew from the App Store or Google Play.",
      HAVE_APP,
    ]);
    expect(squares(page.mount)).toHaveLength(1);
    expect(squares(panel.mount)).toEqual(squares(page.mount));
    expect(panel.mount.querySelector("[data-phone-code]")?.getAttribute("aria-label")).toBe(
      m.settingsDevicesPhoneAppCodeLabel(),
    );
  } finally {
    panel.close();
    page.close();
  }
});
