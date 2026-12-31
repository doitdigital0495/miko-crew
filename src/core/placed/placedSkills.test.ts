import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { SettingsStore } from "@core/storage/settingsStore";
import { describe, expect, it, vi } from "vitest";
import { api, model, placedWorldHooks, world } from "../../../tests/helpers/placedWorld";
import { CONTRACT_CHANGES } from "../connection/contractChanges";
import { Runbooks } from "../runbooks/runbooks";
import { openInMemoryDatabase } from "../storage/db";

/**
 * The runbook skills of crewmates on a computer that runs work, from the
 * home's own runbooks to the files staged there, composed as `createServices`
 * composes them (`tests/helpers/placedWorld.ts`).
 */

// Integration budget (docs/test-cohorts.md): real git, and conversations on two
// sides staging the built-in runbook skills; five times the slowest measured run.
vi.setConfig({ testTimeout: 25_000 });

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

placedWorldHooks({ now: () => Date.now(), reset: () => {} });

const RUNBOOKS = join(__dirname, "../../../resources/runbooks");

/** Every file under `dir`, by its path from there, as base64. */
function filesUnder(dir: string, from = dir): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory()
        ? Object.entries(filesUnder(path, from))
        : [[relative(from, path), readFileSync(path).toString("base64")]];
    }),
  );
}

/** The skill files each folder named `runbook-skills` under `dir` holds. */
function staged(dir: string): Record<string, string>[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory()) return [];
    const path = join(dir, entry.name);
    return entry.name === "runbook-skills" ? [filesUnder(path)] : staged(path);
  });
}

async function twoCrewmates(changes?: readonly string[]) {
  const runbooks = new Runbooks(RUNBOOKS, new SettingsStore(openInMemoryDatabase()));
  const at = await world(undefined, { runbooks, ...(changes ? { changes } : {}) });
  model([{ text: "Done." }, { text: "Done." }]);
  const asked = api.requests.length;
  await at.start("t-one");
  // A fresh read of the runbooks between two starts, as Settings makes.
  runbooks.list();
  await at.start("t-two");
  // Each conversation's skills are staged before its first request.
  await expect.poll(() => api.requests.length).toBeGreaterThanOrEqual(asked + 2);
  const served = at.openedSpecs.at(-1)?.runbooks?.length;
  expect(served).toBeGreaterThan(0);
  const sent = () => at.ordered.filter((channel) => channel === "miko:session:skills").length;
  return { at, runbooks, sent };
}

/** What the home's runbooks serve, laid out as a computer stages it. */
function homeServes(runbooks: Runbooks, names: readonly string[]): Record<string, string> {
  const skills = runbooks.crew({
    kind: "implement",
    place: "project",
    delivery: "direct-pr",
    care: "standard",
    backend: "pi",
  }).skills;
  return Object.fromEntries(
    skills
      .filter(({ name }) => names.includes(name))
      .flatMap(({ name, files }) =>
        Object.entries(files).map(([file, data]) => [join(name, file), data]),
      ),
  );
}

describe("runbook skills on a computer that runs work", () => {
  // INA-774's intent: the skills go to a computer once, by digest, and what a
  // crewmate reads stays the same.
  it("are sent once for two crewmates, named by digest in each open, and staged as the home serves them", async () => {
    const { at, runbooks, sent } = await twoCrewmates();

    expect(sent()).toBe(1);
    for (const spec of at.openedSpecs) expect(spec.runbookSkills).toBeUndefined();
    const names = at.openedSpecs[0]?.runbookSkillRefs?.map(({ name }) => name) ?? [];
    expect(names.length).toBeGreaterThan(1);
    for (const id of ["t-one", "t-two"]) {
      const [files, ...others] = staged(at.folders(id).sessions);
      expect(others).toEqual([]);
      expect(files).toEqual(homeServes(runbooks, names));
    }
  });

  // INA-774's intent: a computer on an older version still works.
  it("travel whole in every open to a computer without the change, which stages the same files", async () => {
    const { at, runbooks, sent } = await twoCrewmates(
      CONTRACT_CHANGES.names.filter((name) => name !== "runbook-skills-once"),
    );

    expect(sent()).toBe(0);
    for (const spec of at.openedSpecs) expect(spec.runbookSkillRefs).toBeUndefined();
    const names = at.openedSpecs[0]?.runbookSkills?.map(({ name }) => name) ?? [];
    expect(names.length).toBeGreaterThan(1);
    for (const id of ["t-one", "t-two"])
      expect(staged(at.folders(id).sessions)).toEqual([homeServes(runbooks, names)]);
  });

  // INA-774's intent: a computer that restarted holds nothing and is sent them again.
  it("are sent again after the computer restarts", async () => {
    const { at, sent } = await twoCrewmates();

    await at.restartComputer();
    await at.inReach();
    model([{ text: "Done." }]);
    const asked = api.requests.length;
    await at.start("t-three");
    await expect.poll(() => api.requests.length).toBeGreaterThan(asked);
    expect(sent()).toBe(2);
  });
});
