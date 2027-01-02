import * as m from "@shared/i18n/messages.generated";
import { APP_STORE_PAGE } from "@shared/sitePages";
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { PhoneGetApp } from "../../src/renderer/src/settings/DevicesLinks";
import { PhoneCode } from "../../src/renderer/src/settings/PhoneCode";
import "../../src/renderer/src/design/styles.css";
import "../../src/renderer/src/settings/devices.css";

/**
 * Get the app on the phone panel (design skill components/devices/PhoneView):
 * the fork has no Google Play listing, so the step shows the App Store's code
 * alone and says which phone it is for.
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

test("with no Google Play listing, Get the app shows the App Store's code alone, for an iPhone or iPad", () => {
  const panel = draw(<PhoneGetApp />);
  const page = draw(<PhoneCode link={APP_STORE_PAGE} />);
  try {
    expect(sayLines(panel.mount)).toEqual([
      "Scan this code with an iPhone’s or iPad’s camera to get Miko Crew from the App Store.",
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
