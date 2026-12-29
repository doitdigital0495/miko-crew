import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import { INTEGRATION_RULE_WORDS } from "../../src/shared/integrations";
import type { SecretsView } from "../../src/shared/secrets";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

// Upstream's per-secret "Always allowed" switch is not offered in Miko Crew, so
// a secret whose saved record says it (a data folder upstream wrote) shows no
// such state and no control for it (docs/secrets.md, "Always allowed"). That
// the record grants nothing is the home's to prove (src/core/secrets).
const ADDED_AT = Date.UTC(2026, 11, 14, 12);

test("a secret saved at Always allowed shows no such state or control", async () => {
  await openSize();
  const home = freshHome();
  const view: SecretsView = {
    ...(home["miko:secrets:view"] as SecretsView),
    availability: "available",
    entries: [
      {
        ref: "map-tiles",
        label: "Map tiles",
        version: 1,
        revision: "a".repeat(64),
        updatedAt: ADDED_AT,
        environment: "MAPS_API_KEY",
        lastRequest: null,
      },
    ],
    alwaysAllowed: ["map-tiles"],
  };
  await openWindow(
    fakeBridge({ ...home, "miko:secrets:shown": { shown: true }, "miko:secrets:view": view }),
  );
  await userEvent.click(page.getByRole("button", { name: m.shellTopBarSettings(), exact: true }));
  await userEvent.click(page.getByRole("tab", { name: m.panelSettingsSecrets(), exact: true }));
  await userEvent.click(page.getByText("Map tiles", { exact: true }));

  await expect.element(page.getByRole("button", { name: "Forget", exact: true })).toBeVisible();

  const wide = page.getByRole("radio", { name: INTEGRATION_RULE_WORDS.allow, exact: true });
  expect(wide.elements()).toHaveLength(0);
  expect(page.getByText(INTEGRATION_RULE_WORDS.allow, { exact: true }).elements()).toHaveLength(0);
  expect(page.getByText(m.settingsSecretsAlwaysNote(), { exact: true }).elements()).toHaveLength(0);
});
