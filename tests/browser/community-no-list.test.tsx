import { SETTINGS_SECTION_NAMES } from "@shared/showActions";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { shown } from "./devicesTab";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * docs/fork-brand.md, "What Miko Crew holds back": Miko Crew has no public
 * list of shared panels and runbooks, so Community shows what the person added
 * and the project's page, and asks for no list.
 */
test("Community shows Added and the project's page where there is no public list", async () => {
  const bridge = fakeBridge(freshHome());
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Community", exact: true }));
  const added = await shown('[data-community-panel="added"]:not([hidden])');
  await expect.poll(() => added.textContent).toContain("You added no panels yet.");
  const tabs = [...document.querySelectorAll<HTMLElement>("[data-community-tab]")];
  expect(tabs.map((one) => one.dataset.communityTab)).toEqual(["added", "links"]);

  for (const [section, door] of [
    [SETTINGS_SECTION_NAMES.panels, "community-panels"],
    [SETTINGS_SECTION_NAMES.runbooks, "community-runbooks"],
  ] as const) {
    await userEvent.click(page.getByRole("tab", { name: section, exact: true }));
    await expect
      .poll(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent)
      .toContain(section);
    expect(document.querySelector(`[data-setting="${door}"]`), section).toBeNull();
  }
  expect(bridge.requests("miko:settings:listings:find")).toEqual([]);
  expect(bridge.requests("miko:settings:listings:copies")).toEqual([]);
});
