import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import releaseSource from "../../packaging/release-source.json" with { type: "json" };
import { PhoneDownload } from "../../src/renderer/src/settings/DevicesLinks";
import { PHONE_CODE_QUIET, phoneCodeModules } from "../../src/shared/phoneCode";

function draw(check: (mount: HTMLElement) => void) {
  const mount = document.createElement("div");
  document.body.append(mount);
  const root = createRoot(mount);
  try {
    act(() => root.render(<PhoneDownload />));
    check(mount);
  } finally {
    act(() => root.unmount());
    mount.remove();
  }
}

// INA-553 replaces the Apple and Play store choices with an Android-only download.
test("Get the app offers one Android download code and tells existing installs how to join", () => {
  draw((mount) => {
    expect(
      [...mount.querySelectorAll(".fm-devices-panel-say")].map((say) => say.textContent),
    ).toEqual([
      "Scan this code with your Android phone’s camera to download Miko Crew.",
      "If Miko Crew is already on your phone, press I have the app.",
    ]);
    expect(
      [...mount.querySelectorAll("[data-phone-code]")].map((code) =>
        code.getAttribute("aria-label"),
      ),
    ).toEqual(["Scan this code to download Miko Crew for Android"]);
  });
});

// The same approval puts the installable Android file on the home feed, not in an app store.
test("the Android download code points to the home feed's APK", () => {
  draw((mount) => {
    const expected = phoneCodeModules(`${releaseSource.downloadBase}android/miko-crew.apk`);
    const modules = mount.querySelector("[data-phone-code] path")?.getAttribute("d") ?? "";
    const dark = new Set(
      [...modules.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(([, x, y]) => `${x},${y}`),
    );
    expect(
      expected.map((row, y) =>
        row.map((_, x) => dark.has(`${x + PHONE_CODE_QUIET},${y + PHONE_CODE_QUIET}`)),
      ),
    ).toEqual(expected);
  });
});
