/**
 * Held in Miko Crew (`ACTION_APPROVAL_COVERS_CHECK_RUN`): the captain's
 * approval of one exact action, run and passed, does not stand for the
 * approval of the check that declares resources and observed that run.
 */

import { createHash } from "node:crypto";
import type {
  KeptValidationInput,
  LiveValidation,
  ValidationScenario,
} from "@shared/liveValidation";
import { describe, expect, it } from "vitest";
import { decideValidation, recordValidation } from "./liveValidation";

const head = "a".repeat(40);
const later = "b".repeat(40);
const upload: ValidationScenario = {
  id: "internal-upload",
  source: "Put the phone app on the store's internal track.",
  importance: "required",
  action: "Dispatch the release workflow for the internal track only.",
  expected: "The workflow passes and the store confirms the signed build on internal.",
  adverse: "Reconcile an unknown outcome without repeating it.",
  environment: "Hosted runners and the store's internal track",
  signal: "The run's head, its jobs and the store's read-back",
  boundary: "Release workflow, signing and the live internal track",
  resources: "Configured signing and the store's service account",
  cost: "Free hosted runners; one internal build and a tag",
};
const listing: ValidationScenario = {
  ...upload,
  id: "listing",
  action: "Publish the store listing.",
  resources: "The store's service account",
  cost: "One listing edit",
};
const ctx = (at = head) => ({ head: at, deviceId: null, at: 1 });

function planned(scenarios: ValidationScenario[], state?: LiveValidation, at = head) {
  return recordValidation(
    state,
    {
      kind: "plan",
      previousRevision: state?.scenarioRevision ?? 0,
      reason: "Release the phone app to internal testers.",
      scenarios,
    },
    ctx(at),
  );
}

function effect(id: string, scenario = upload.id, extra: Record<string, unknown> = {}) {
  return {
    kind: "request" as const,
    request: {
      kind: "effect" as const,
      id,
      head,
      scenario,
      action: "Dispatch the release workflow once, internal track only",
      destination: "The store's internal track",
      audience: "Existing internal testers",
      visibility: "others" as const,
      persistent: true,
      purpose: "Put the candidate in front of internal testers",
      lastingEffects: "One internal build, a tag and a 14-day workflow artifact",
      cleanup: "None; the build stays on internal",
      access: "Configured signing and the store's service account",
      preChange: false,
      prerequisitePublication: false,
      ...extra,
    },
  };
}

function cleared(state: LiveValidation, at = head) {
  return recordValidation(
    state,
    {
      kind: "review",
      head: at,
      revision: state.runs.at(-1)?.revision ?? 0,
      code: "clear",
      coverage: "complete",
      coverageReason: "The scenarios cover the release.",
      effects: state.permissions
        .filter((item) => item.request.kind === "effect")
        .map((item) => item.request.id),
      omitted: [],
      verdict: "inconclusive",
      reason: "The code and the exact dispatch are cleared; no run yet.",
    },
    {
      ...ctx(at),
      reviewer: "reviewer",
      assignment: {
        head: at,
        revision: state.runs.at(-1)?.revision ?? 0,
        scenarioRevision: state.scenarioRevision,
        effects: state.permissions.map((item) => item.request.id),
      },
    },
  );
}

function clicked(state: LiveValidation, request: string) {
  const bound = recordValidation(
    state,
    { kind: "decision", request, card: `${request}-card`, action: "approve" },
    { ...ctx(), decision: { offer: `${request}-offer` } },
  );
  return decideValidation(bound, {
    card: `${request}-card`,
    offer: `${request}-offer`,
    action: "approve",
    label: "Approve one internal upload",
    head,
    at: 3,
  });
}

type Context = Partial<Parameters<typeof recordValidation>[2]>;

function moved(
  state: LiveValidation,
  request: string,
  to: "started" | "succeeded" | "failed" | "unknown",
  context: Context = {},
) {
  return recordValidation(
    state,
    { kind: "effect-state", request, state: to, evidence: `The dispatch ${to}.` },
    { ...ctx(), ...context },
  );
}

type Observed = "pass" | "fail" | "untested";

function observed(
  state: LiveValidation,
  id: string,
  results: Record<string, Observed>,
  at = head,
  allowances?: Parameters<typeof recordValidation>[2]["allowances"],
) {
  const observations = state.scenarios.map(
    (scenario): Extract<KeptValidationInput, { kind: "run" }>["observations"][number] => {
      const result = results[scenario.id] ?? "untested";
      return result === "untested"
        ? {
            scenario: scenario.id,
            result,
            live: false,
            actual: "Not part of this run.",
            evidence: [],
            standIns: [],
            unproven: [scenario.expected],
            attempted: ["Read the workflow's scope; this run does not reach it."],
            missingCapability: scenario.boundary,
            reason: "A separate approval runs it.",
          }
        : {
            scenario: scenario.id,
            result,
            live: true,
            actual: result === "pass" ? scenario.expected : "The workflow failed before upload.",
            evidence: ["receipt"],
            standIns: [],
            unproven: [],
            attempted: [],
          };
    },
  );
  const verdict = observations.some((item) => "result" in item && item.result === "fail")
    ? "no-go"
    : observations.some((item) => "result" in item && item.result === "untested")
      ? "inconclusive"
      : "go";
  return recordValidation(
    state,
    {
      kind: "run",
      id,
      head: at,
      scenarioRevision: state.scenarioRevision,
      completion: "complete",
      verdict,
      reason: "Read the dispatched run and the store's read-back.",
      observations,
      evidence: [
        {
          id: "receipt",
          description: "The dispatch receipt and the store's read-back",
          file: "receipt.txt",
          digest: "e".repeat(64),
          bytes: 512,
        },
      ],
    },
    { ...ctx(at), ...(allowances ? { allowances } : {}) },
  );
}

/** An upload the captain approved on its card and the reviewer cleared, not yet started. */
const approved = () =>
  clicked(cleared(recordValidation(planned([upload]), effect("upload"), ctx())), "upload");

describe("an approved exact action's one run needs the check's own approval", () => {
  it("refuses a run of the check on the approved action alone, asking for the check's own approval", () => {
    const ran = moved(moved(approved(), "upload", "started"), "upload", "succeeded");
    expect(() => observed(ran, "build-13", { [upload.id]: "pass" })).toThrow("needs your approval");
    expect(() => observed(ran, "build-13", { [upload.id]: "pass" })).not.toThrow(
      "covers the run that observed it",
    );
  });

  it("records an observed failure under no approval", () => {
    const ran = moved(moved(approved(), "upload", "started"), "upload", "failed");
    const state = observed(ran, "failed-run", { [upload.id]: "fail" });
    expect(state.runs.at(-1)).toMatchObject({ verdict: "no-go" });
    expect(state.runs.at(-1)?.checkApprovals).toBeUndefined();
  });

  it("asks for the check's approval whether the action is unused, started, unknown or settled", () => {
    const ready = approved();
    const started = moved(ready, "upload", "started");
    const unknown = moved(started, "upload", "unknown");
    for (const state of [ready, started, unknown, moved(unknown, "upload", "succeeded")])
      expect(() => observed(state, "run", { [upload.id]: "pass" })).toThrow("needs your approval");
  });

  it("records none of the action's runs, first or again", () => {
    const ran = moved(moved(approved(), "upload", "started"), "upload", "succeeded");
    for (const id of ["build-13", "again"])
      expect(() => observed(ran, id, { [upload.id]: "pass" })).toThrow("needs your approval");
  });

  it("covers no version, scenario or cost, the action's own included", () => {
    const ran = moved(moved(approved(), "upload", "started"), "upload", "succeeded");
    for (const [state, at] of [
      [ran, head],
      [ran, later],
      [planned([upload, listing], ran), head],
      [planned([{ ...upload, cost: "Paid runners; one internal build and a tag" }], ran), head],
    ] as const)
      expect(() => observed(state, "run", { [upload.id]: "pass" }, at)).toThrow(
        "needs your approval",
      );
  });

  it("never counts a prerequisite publication's approval as its check's", () => {
    const asked = recordValidation(
      planned([upload]),
      effect("publish", upload.id, {
        prerequisitePublication: true,
        publication: { repoId: "repo", branch: "release" },
      }),
      { ...ctx(), publication: { repoId: "repo", branch: "release" } },
    );
    const publication = { publication: { repoId: "repo", branch: "release" } };
    const published = moved(
      moved(clicked(cleared(asked), "publish"), "publish", "started", publication),
      "publish",
      "succeeded",
      publication,
    );
    expect(() => observed(published, "after-publish", { [upload.id]: "pass" })).toThrow(
      "needs your approval",
    );
  });

  it("counts no action started under a kept yes as the check's approval", () => {
    const yes = { card: "release-card", words: "Upload internal builds", at: 2 };
    const asked = recordValidation(
      planned([upload]),
      effect("upload", upload.id, { allowance: yes.card }),
      { ...ctx(), allowances: [yes] },
    );
    const ran = moved(
      moved(cleared(asked), "upload", "started", { allowances: [yes] }),
      "upload",
      "succeeded",
    );
    expect(() => observed(ran, "build-13", { [upload.id]: "pass" }, head, [])).toThrow(
      "needs your approval",
    );
  });
});

/**
 * Held in Miko Crew (`VALIDATION_WRITES_CARRY`): a write the forge gateway
 * sends as its exact call starts only at the version it was asked at.
 */
describe("an exact write starts only at the version it was asked at", () => {
  it("refuses to start it at a later version, though that version's code is cleared", () => {
    const dispatch = effect("dispatch", upload.id, {
      forgeWrite: {
        host: "github.com",
        method: "POST",
        path: "/repos/octo/meter/actions/workflows/android-release.yml/dispatches",
        bodyDigest: createHash("sha256").update('{"ref":"main"}').digest("hex"),
      },
    });
    const yes = clicked(cleared(recordValidation(planned([upload]), dispatch, ctx())), "dispatch");
    expect(() => moved(cleared(yes, later), "dispatch", "started", { head: later })).toThrow(
      "Only the current version's approved action may start",
    );
  });

  // The review's finding stale-allowance-forces-card: a write asked under a direction whose revision
  // moved before it started cannot start on its old snapshot, so asking again takes the current
  // one and starts with no card, as the same request at a new version did before this change.
  it("takes a fresh request for the same write once the direction it named has a newer revision", () => {
    const yes = {
      card: "d:d-release-internal",
      words: "Dispatch the internal release without asking",
      at: 2,
      revision: 1,
    };
    const revised = { ...yes, revision: 2 };
    const forgeWrite = {
      host: "github.com",
      method: "POST",
      path: "/repos/octo/meter/actions/workflows/android-release.yml/dispatches",
      bodyDigest: createHash("sha256").update('{"ref":"main"}').digest("hex"),
    };
    const asked = cleared(
      recordValidation(
        planned([upload]),
        effect("dispatch", upload.id, { allowance: yes.card, forgeWrite }),
        { ...ctx(), allowances: [yes] },
      ),
    );
    expect(() => moved(asked, "dispatch", "started", { allowances: [revised] })).toThrow(
      `No current consent from ${yes.card} stands on this task.`,
    );
    const again = cleared(
      recordValidation(
        asked,
        effect("dispatch-2", upload.id, { allowance: yes.card, forgeWrite }),
        { ...ctx(), allowances: [revised] },
      ),
    );
    const started = moved(again, "dispatch-2", "started", { allowances: [revised] });
    expect(started.permissions.find((item) => item.request.id === "dispatch-2")).toMatchObject({
      state: "started",
      yes: yes.card,
    });
  });

  // A record saved before the update can hold a write already started at a later version.
  it("starts no write at a later version under a kept yes either", () => {
    const yes = {
      card: "d:d-release-internal",
      words: "Dispatch the internal release without asking",
      at: 2,
      revision: 1,
    };
    const dispatch = effect("dispatch", upload.id, {
      allowance: yes.card,
      forgeWrite: {
        host: "github.com",
        method: "POST",
        path: "/repos/octo/meter/actions/workflows/android-release.yml/dispatches",
        bodyDigest: createHash("sha256").update('{"ref":"main"}').digest("hex"),
      },
    });
    const asked = cleared(
      recordValidation(planned([upload]), dispatch, { ...ctx(), allowances: [yes] }),
    );
    expect(() =>
      moved(cleared(asked, later), "dispatch", "started", { head: later, allowances: [yes] }),
    ).toThrow("Only the current version's approved action may start");
  });
});
