import type { GoBackPlan, WentBack } from "@core/storage/recordGoBack";
import { RecordCopyError } from "@core/storage/savedDataCompatibility";
import { describe, expect, it } from "vitest";
import { answerGoBackCommand, GO_BACK_USAGE, type GoBackSeams, goBackCommand } from "./command";

/**
 * The go-back command: "a tested way to put that copy back under the previous
 * version", which says what is lost before it changes anything.
 */

const MADE_AT = "2026-12-28T09:30:00.000Z";
const versions = { database: 177, knowledge: 5, format: 1 };
const plan: GoBackPlan = {
  kind: "ready",
  copy: {
    schemaVersion: 1,
    madeAt: MADE_AT,
    madeBy: "2.0.0",
    from: versions,
    to: versions,
    files: [],
  },
};

function seams(overrides: Partial<GoBackSeams> = {}) {
  const steps: string[] = [];
  const base: GoBackSeams = {
    holdFolder: () => steps.push("hold") > 0,
    releaseFolder: () => steps.push("release"),
    plan: async () => plan,
    goBack: async (): Promise<WentBack> => {
      steps.push("go back");
      return { kind: "done", madeAt: MADE_AT, newer: "/data/after-update-1" };
    },
  };
  return { steps, seams: { ...base, ...overrides } };
}

describe("the go-back command", () => {
  it("is the word go-back after the app's own arguments", () => {
    expect(goBackCommand(["/app/MikoCrew", "go-back", "yes"], false)).toEqual(["yes"]);
    expect(goBackCommand(["/app/MikoCrew", "--user-data-dir=/x", "go-back"], false)).toEqual([]);
    expect(goBackCommand(["/app/MikoCrew", "help"], false)).toBeNull();
  });

  it("by itself changes nothing, and says what going back leaves out and how to do it", async () => {
    const { steps, seams: s } = seams();
    const answer = await answerGoBackCommand([], s);
    expect(answer.code).toBe(0);
    expect(answer.out).toContain("leaves out everything done in Miko Crew since then");
    expect(answer.out).toContain("infinitary go-back yes");
    expect(steps).toEqual(["hold", "release"]);
  });

  it("goes back on yes, and says to install the previous version and where the newer work is", async () => {
    const { steps, seams: s } = seams();
    const answer = await answerGoBackCommand(["yes"], s);
    expect(answer).toMatchObject({ code: 0, error: "" });
    expect(answer.out).toContain("Install the previous version before you open Miko Crew again");
    expect(answer.out).toContain("/data/after-update-1");
    expect(steps).toEqual(["hold", "go back", "release"]);
  });

  it("does nothing while Miko Crew runs on the folder, or on any other word", async () => {
    const running = seams({ holdFolder: () => false });
    expect(await answerGoBackCommand(["yes"], running.seams)).toMatchObject({
      code: 1,
      error: expect.stringContaining("Miko Crew is open on this computer"),
    });
    expect(running.steps).toEqual([]);
    const other = seams();
    expect(await answerGoBackCommand(["now"], other.seams)).toEqual({
      code: 2,
      out: "",
      error: `${GO_BACK_USAGE}\n`,
    });
    expect(other.steps).toEqual([]);
  });

  it("says why it could not, and lets the folder go", async () => {
    const cases: [Partial<GoBackSeams>, string][] = [
      [{ goBack: async () => ({ kind: "none" }) }, "There is no copy from before an update"],
      [{ goBack: async () => ({ kind: "damaged" }) }, "is damaged"],
      [
        {
          goBack: () =>
            Promise.reject(new RecordCopyError("room", { needed: 3 * 1024 ** 3, free: 1024 ** 3 })),
        },
        "needs 3.0 GB free, and this computer has 1.0 GB",
      ],
      [{ goBack: () => Promise.reject(new Error("the file is held")) }, "Run this again"],
    ];
    for (const [overrides, words] of cases) {
      const { steps, seams: s } = seams(overrides);
      const answer = await answerGoBackCommand(["yes"], s);
      expect(answer).toMatchObject({ code: 1, error: expect.stringContaining(words) });
      expect(steps.at(-1)).toBe("release");
    }
  });
});
