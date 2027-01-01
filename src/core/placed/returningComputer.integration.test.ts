import { spawnSync } from "node:child_process";
import { expect, it, vi } from "vitest";
import { electronBinary } from "../../../tests/helpers/electronBundle";
import { bundleNodeProcess } from "../../../tests/helpers/recordProcessBundle";
import { scratchDir } from "../../../tests/helpers/scratchDirs";

// Five times the fastest run on Linux (28.8 s), rounded up (docs/test-cohorts.md, "Budgets").
vi.setConfig({ testTimeout: 145_000 });

// Integration budget (docs/test-cohorts.md): a vite build and the Electron binary, once, its
// process peaking at 2 GB of memory.
//
// Intent: INA-773, "Reopening about 90 conversations on one returning work
// computer no longer runs Miko Crew out of its JavaScript memory", from
// INA-772's crash: 84 orders of 17.8 MB each were all text at once on a heap
// that already held 1.5 GB.
async function reopenNinety(changes = "") {
  const entry = await bundleNodeProcess("tests/helpers/returningComputerProcess.ts");
  const run = spawnSync(
    electronBinary(),
    [entry, scratchDir("miko-crew-returning-"), ...(changes ? [changes] : [])],
    { encoding: "utf8", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
  );
  expect(run.status, run.stderr.slice(-2_000)).toBe(0);
  const result = JSON.parse(run.stdout.trim().split("\n").at(-1) ?? "{}");
  expect(result.electron).toEqual(expect.any(String));
  expect(result.beforeMb).toBeGreaterThanOrEqual(1_500);
  expect(result.asked).toEqual(Array.from({ length: 90 }, (_, index) => `task-${index + 1}`));
  expect(result.reopened).toBe(90);
  return result;
}

it("opens 90 conversations again for a returning computer on a heap that already holds 1.5 GB", async () => {
  const result = await reopenNinety();
  // All at once, the orders held 1,600 MB more; one at its turn holds 18 MB, or 36 MB while the
  // next is written.
  expect(result.grewMb).toBeLessThan(100);
});

// Intent: INA-774, the runbook skills go to a computer once, not in every order that opens a
// conversation.
it("sends a returning computer the skills once for its 90 conversations", async () => {
  const result = await reopenNinety("runbook-skills-once");
  expect(result.skillSends).toBe(1);
  // An order that carried the skills would be 18 MB.
  expect(result.longestOpen).toBeLessThan(64 * 1024);
  expect(result.grewMb).toBeLessThan(100);
});
