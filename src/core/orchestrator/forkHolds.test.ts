import { DECISION_USES } from "@shared/decisionUses";
import { invokeContract } from "@shared/ipc";
import { autonomyForRecord } from "@shared/repos";
import { expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { fakeClockEachTest, setup, toolsOf } from "../../../tests/helpers/firstmateHarness";
import { voiceHoldOf } from "../call/voiceCardActs";
import { CONTRACT_CHANGES, contractChange, listsChange } from "../connection/contractChanges";
import { standingAuthorization } from "./mergeAuthorization";

/**
 * Upstream behaviors Miko Crew keeps switched off (docs/fork-brand.md): what a
 * saved direction, a paired view and a call's voice may not do.
 */

fakeClockEachTest();

it("serves no direction for a new task's asks and refuses one sent anyway", async () => {
  const h = setup({ db: freshDatabase() });
  await h.agent.converse("Fix the settings choice.");
  const tool = toolsOf(h.specs).get("spawn_crewmate");
  if (!tool) throw Error("Missing spawn_crewmate");
  const served = (tool as unknown as { parameters: { properties: object } }).parameters.properties;
  expect(served).not.toHaveProperty("direction");
  expect(served).not.toHaveProperty("direction_item");
  expect(served).not.toHaveProperty("leave_merging_to_project");
  for (const shape of [
    { rigor_ask: "quick" },
    { delivery_ask: "local-only" },
    { autonomy_ask: true },
    { runs_on_ask: "this-mac" },
  ]) {
    const said = await tool.execute("spawn_crewmate", {
      title: "Fix settings",
      goal: "Keep the settings choice on restart.",
      shape,
      direction: "d:d-meter",
    });
    expect(said.content[0]?.text).toContain("direction is not an input of this tool");
  }
  expect(h.tasks.list().map((task) => task.title)).not.toContain("Fix settings");
});

it("reads a saved approval a direction issued, or an autonomy it turned on, as none", () => {
  const approval = { status: "standing", issuer: "direction" };
  expect(standingAuthorization({ mergeAuthorization: approval } as never)).toBeUndefined();
  expect(
    autonomyForRecord(
      { shape: { autonomy_ask: true, autonomy_direction: { id: "d-meter" } } },
      false,
    ),
  ).toBe(false);
  expect(
    autonomyForRecord(
      {
        shape: { policies: { autonomy: true, autonomyDirection: { id: "d-meter" } } },
      },
      false,
    ),
  ).toBe(false);
  expect(DECISION_USES.map((use) => use.id)).not.toContain("merge");
});

it("keeps at the first mate's computer what a paired view could not do", () => {
  for (const channel of [
    "miko:settings:panels:set",
    "miko:plugins:off-panels",
    "miko:admin-step:home",
    "miko:home-update:check",
    "miko:home-update:channel",
    "miko:home-login:set",
    "miko:auth:install-client",
  ] as const)
    expect(invokeContract[channel].reach, channel).toBe("home");
  for (const name of [
    "admin-steps",
    "home-settings",
    "home-update-check",
    "move-from-a-view",
    "shared-list",
  ])
    expect(listsChange(CONTRACT_CHANGES.names, contractChange(name)), name).toBe(false);
});

it("leaves a merge, a discard, a draft send, a kept write and an approval to the click on a call", () => {
  const holds = {
    allowanceActions: ["allow"],
    validationDecision: false,
    stepCard: false,
    skippingReviews: [],
  };
  const button = { id: "go", label: "Go" };
  for (const action of [
    { ...button, effect: { kind: "merge", after: "close" } },
    { ...button, effect: { kind: "request_write", ask: "a" } },
    { ...button, effect: { kind: "settle", mode: "discard" } },
    { ...button, sendDraft: "draft-1" },
    { ...button, id: "allow" },
    { ...button, label: "Approve and build" },
  ])
    expect(voiceHoldOf(action as never, holds), JSON.stringify(action)).toBe("click");
  expect(voiceHoldOf(button as never, { ...holds, planCard: true })).toBe("click");
});
