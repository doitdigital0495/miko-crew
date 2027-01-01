import { CREWMATE_WORDS } from "@shared/crewTranscript";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { CREWMATE_FILES_TASK as TASK_ID } from "../fixtures/crewmateTabFiles";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/** The ask (INA-792): "Say in the task's conversation view that output was slimmed." */
test("the Crewmate tab of a slimmed conversation says tool output was removed", async () => {
  const bridge = fakeBridge(subscribed(await seededHome()));
  bridge.answer("miko:tasks:crewmate", () => ({
    taskId: TASK_ID,
    earlier: 0,
    revision: "1",
    slimmed: true,
    lines: [{ kind: "said", id: "l1", at: Date.UTC(2026, 11, 1, 8), text: "I check the footer." }],
  }));
  await openSize();
  await openWindow(bridge);
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.getState().openCrewmateView(TASK_ID);
  await expect.element(page.getByText(CREWMATE_WORDS.slimmed)).toBeVisible();
  await expect.element(page.getByText("I check the footer.")).toBeVisible();
  // A slimmed session no longer reads as it ran.
  await expect.element(page.getByText(CREWMATE_WORDS.closedSlimmed)).toBeVisible();
  expect(document.body.textContent).not.toContain(CREWMATE_WORDS.closed);
});
