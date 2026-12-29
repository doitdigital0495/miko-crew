/**
 * Held in Miko Crew: only the person's explicit request changes a task's care.
 * No bundled guidance has the first mate or a crewmate change it from a risk
 * radar reading under a standing direction.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { careGuideFor } from "./piResources";

const care = (file: string) => `resources/runbooks/care/${file}`;

describe("care under a standing direction that reads the risk radar", () => {
  it("is asked of no first mate", () => {
    expect(readFileSync(care("guide.md"), "utf8")).not.toMatch(/risk radar|Lower care/);
    const manifest = readFileSync(care("runbook.json"), "utf8");
    expect(manifest).not.toContain("radar");
    expect(existsSync(care("radar.md"))).toBe(false);
  });

  it("is asked of no crewmate at any care", () => {
    for (const rigor of [undefined, "quick", "standard", "reviewed"] as const) {
      const served = careGuideFor(rigor ? ({ rigor } as never) : undefined).join("\n");
      expect(served).not.toMatch(/risk radar|standing direction may name/);
    }
  });
});
