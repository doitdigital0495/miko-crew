import { describe, expect, it } from "vitest";
import {
  partReach,
  phoneDecision,
  phoneRepeatPlan,
  requestedParts,
} from "../scripts/affected-phone";
import { phoneFileOwners, unownedPhoneFiles } from "../scripts/phone-part-owners";
import { PHONE_PARTS } from "../scripts/phone-test-plan";

// Approved cuts 1-4 (`phone-chooser.test.ts` holds the rest): which parts a changed path selects.
describe("the approved phone-check cuts", () => {
  // Secrets staging: its native approval and key-recovery checks belong to rest.
  // Regression: the new owner registry treated these real production files as unknown.
  it.for([
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ApprovalKey.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSecrets.swift",
  ])("selects the existing Secrets checks without inventing edited tests for %s", (path) => {
    const reach = partReach([path], "", [], () => undefined);
    const parts = requestedParts([path], reach).map(({ part }) => part);
    expect(unownedPhoneFiles([path])).toEqual([]);
    expect(parts).toEqual(["rest"]);
    expect(phoneRepeatPlan(parts, reach).repeatParts).toEqual([]);
  });

  it("selects only task-update parts when their standalone fixture changes", () => {
    const path = "tests/helpers/phoneTaskFixtures.ts";
    const expected = PHONE_PARTS.filter(
      (part) => "test" in part && part.test.startsWith("testTaskList"),
    ).map(({ name }) => name);
    expect(expected.length).toBeGreaterThan(0);
    expect(phoneFileOwners(path)).toEqual(expected);
    const reach = partReach([path], "", [], () => undefined);
    expect(requestedParts([path], reach).map(({ part }) => part)).toEqual(expected);
  });

  // INA-366: a change only to the desk fixture selected no phone part, so neither panels journey ran before the batch.
  // The test home's panel controls and each fixture panel they copy select the parts whose tests call those controls.
  it.for([
    ["tests/fixtures/phone-panels/phone-desk/panel.tsx", ["panels"]],
    ["tests/fixtures/phone-panels/phone-desk/manifest.json", ["panels"]],
    ["tests/fixtures/phone-panels/phone-shy/panel.tsx", ["panels"]],
    ["tests/fixtures/phone-panels/phone-tally/server.ts", ["project-filter", "panels"]],
    ["tests/fixtures/panel-cards/reading-list/panel.tsx", ["project-filter", "panels"]],
    ["tests/fixtures/panel-files/reports/kept.ts", ["panels-files"]],
    [
      "tests/helpers/phonePanels.ts",
      ["project-filter", "languages", "panels-files", "panels", "panels-folded"],
    ],
  ] as const)("selects the parts that seed %s", ([path, expected]) => {
    const { run, reasons } = phoneDecision([path]);
    expect(run).toBe(true);
    const reach = partReach(reasons, "", [], () => undefined);
    expect(requestedParts(reasons, reach).map(({ part }) => part)).toEqual(expected);
  });

  // INA-373: every other helper and fixture the test home loads or copies selected no phone part unless a hand-kept
  // list named it, so phoneSsh.ts or the cards fixture's sound ran no part. Each now selects the parts whose tests call
  // what it answers or copies; the test home's shared machinery runs the smoke part, as any input no part owns does;
  // and a path a part owns outside ios/, such as the tailscale part's build script, is an input too.
  it.for([
    ["tests/helpers/phoneSsh.ts", ["address"]],
    [
      "tests/helpers/phoneTalk.ts",
      [
        "cards-merge",
        "cards-run",
        "cards-secret",
        "fold",
        "homes",
        "move-reach",
        "project-filter",
        "push",
        "rest",
        "sent-rows",
        "talk-compose",
        "talk-drafts",
        "talk-tasks",
      ],
    ],
    [
      "tests/helpers/phoneCrewCards.ts",
      [
        "card-questions",
        "cards-copy",
        "cards-diagram",
        "cards-drafts",
        "cards-end",
        "cards-merge",
        "cards-new-version",
        "cards-place",
        "cards-reader",
        "cards-revised-scroll",
        "cards-run",
        "cards-stack",
        "cards-swipe",
        "cards-top-bar",
        "fold",
        "languages",
        "task-files",
        "tasks-rest",
      ],
    ],
    ["tests/fixtures/sound/tone.wav", ["body-field", "cards-form", "cards-media", "talk-drafts"]],
    [
      "tests/fixtures/demo/moving-box.mp4",
      ["body-field", "cards-form", "cards-media", "talk-drafts", "task-files"],
    ],
    ["tests/fixtures/app-store/launch/map-data.json", ["join-read"]],
    ["tests/helpers/phoneHome.ts", ["join-read"]],
    ["tests/e2e/mockProvider.ts", ["join-read"]],
    ["scripts/build-phone-tailscale.sh", ["tailscale"]],
  ] as const)("selects the parts whose tests use %s", ([path, expected]) => {
    const { run, reasons } = phoneDecision([path]);
    expect(run).toBe(true);
    const reach = partReach(reasons, "", [], () => undefined);
    expect(
      requestedParts(reasons, reach)
        .map(({ part }) => part)
        .sort(),
    ).toEqual(expected);
  });
});
