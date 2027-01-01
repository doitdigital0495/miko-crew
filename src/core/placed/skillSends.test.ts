import type { PlacedSpec } from "@shared/work";
import { describe, expect, it } from "vitest";
import { ArrivedSkills } from "../helper/arrivedSkills";
import { SkillSends } from "./skillSends";

/**
 * The home's sends against the computer's own store of them
 * (`ArrivedSkills`), for the order of things no connection can be made to
 * hit on demand (`runbook-skills-once.md`).
 */

const spec = {
  runbookSkills: [{ name: "lessons", files: { "SKILL.md": "VGVhY2guCg==" } }],
} as unknown as PlacedSpec;

function computer() {
  let arrived = new ArrivedSkills();
  const sends: number[] = [];
  const opened: PlacedSpec[] = [];
  const home = new SkillSends({
    devices: {
      ask: async (_device, _channel, args) => {
        const [keep] = args as Parameters<ArrivedSkills["keep"]>[0];
        sends.push(keep.skills.length);
        arrived.keep([keep]);
        return { ok: true };
      },
    },
    takes: () => true,
  });
  return {
    sends,
    opened,
    open: () =>
      home.open("there", spec, async (named) => {
        const answer = arrived.resolve(named);
        if ("needsSkills" in answer) return answer;
        opened.push(answer.spec);
        return {};
      }),
    /** The computer holds nothing again, with the home none the wiser. */
    emptied: () => {
      arrived = new ArrivedSkills();
    },
    outOfReach: () => home.forget("there"),
  };
}

// INA-774's intent: the skills go to a computer once, and what a crewmate
// reads stays the same.
describe("sending runbook skills to a computer", () => {
  it("sends once for opens asked together, each opening with the same files", async () => {
    const there = computer();

    await Promise.all([there.open(), there.open(), there.open()]);

    expect(there.sends).toEqual([1]);
    expect(there.opened.map((one) => one.runbookSkills)).toEqual(
      Array.from({ length: 3 }, () => spec.runbookSkills),
    );
  });

  it("sends again to a computer that answers it no longer holds them", async () => {
    const there = computer();
    await there.open();
    there.emptied();

    await Promise.all([there.open(), there.open()]);

    expect(there.sends).toEqual([1, 1]);
    expect(there.opened).toHaveLength(3);
  });

  it("sends again after the computer was out of reach", async () => {
    const there = computer();
    await there.open();
    there.outOfReach();

    await there.open();

    expect(there.sends).toEqual([1, 1]);
  });
});
