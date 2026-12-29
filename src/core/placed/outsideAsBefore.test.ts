import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { GOOGLE_DATA_KEPT, NOTICE_ACCEPTED } from "@shared/integrations";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import { outsideDataDeletedNote } from "@shared/savedOutsideData";
import { expect, it, vi } from "vitest";
import { startGoogleStandIn } from "../../../tests/helpers/googleStandIn";
import { allowIntegrationReads } from "../../../tests/helpers/integrationApprovals";
import {
  adoptHere,
  computerAccount,
  gate,
  gitProject,
  MODEL,
  model,
  PROVIDER,
  placedWorldHooks,
  stops,
  world,
} from "../../../tests/helpers/placedWorld";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { READ_HOUR_MS } from "../integrations";
import { crewmateSessionsDir, crewmateTempDir } from "../paths";

/**
 * Deletion of outside content as this app ships it: it touches what it
 * touched before upstream widened it (`widerOutsideDeletion.ts`), and the
 * real switch is read here, unmocked. Past its days or on the captain's
 * delete, the task's record here is cleaned, while a task folder set aside by
 * a move, here or on a computer that runs work, and the words in a copy left
 * on a computer stay byte for byte, unmerged files with them. A saved
 * attachment in a left copy still goes, as it did.
 */

// Integration budget (docs/test-cohorts.md, "Budgets"): one or two moves over a real connection.
vi.setConfig({ testTimeout: 20_000 });

// As placedWorkingCopies.test.ts: git here runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/** The home's one clock: the wall clock, moved on past Google's days. */
let ahead = 0;
placedWorldHooks({
  now: () => Date.now() + ahead,
  reset: () => {
    ahead = 0;
  },
});

const TASK = "t-lena";
const NOTE = outsideDataDeletedNote(GOOGLE_DATA_KEPT.what);
const PAST_ITS_DAYS = GOOGLE_DATA_KEPT.days * 24 * 60 * 60 * 1000 + 2 * READ_HOUR_MS;
const ANSWERED = "Lena's message is answered.";
const PAYMENT = "Payment is due by Nov 4.";
const LENA = {
  from: "Lena Ortiz <lena@ortiz-studio.com>",
  subject: "Invoice 2214 for the October shoot",
  text: `Hi Ada,\n\nThe invoice for the October shoot is attached. ${PAYMENT}\n\nThanks,\nLena`,
  attachment: {
    name: "invoice-2214.pdf",
    type: "application/pdf",
    size: 9,
    bytes: Buffer.from("made-up 1"),
  },
};

/**
 * A task whose crewmate, `where` it starts, saved the invoice Lena sent and
 * read her message in its shell, and ended its turn.
 */
async function answeredLena(where: "here" | "there", attach = true) {
  const google = await startGoogleStandIn();
  stops.push(() => google.close());
  // What this Mac holds of its project is what a move off a computer out of reach continues from.
  const project = await gitProject();
  const at = await world(() => project.forge(Buffer.from("")), {
    google: { base: google.base },
    runsHere: true,
    signedInTo: [computerAccount("acct_placed_there", PROVIDER)],
    served: [{ accountId: "acct_placed_there", models: [{ provider: PROVIDER, id: MODEL }] }],
  });
  const home = at.home();
  const { integrations, outsideData } = home;
  if (!integrations || !outsideData) throw new Error("The home composes Google here.");
  await integrations.signIn("google", NOTICE_ACCEPTED);
  allowIntegrationReads(integrations);
  const { repo } = await adoptHere(home.repos, project.home);

  const printed = join(scratchDir("miko-crew-left-folders-"), "answer.txt");
  const read = gate();
  model([
    {
      tools: [{ name: "bash", args: { command: `cat '${printed}'`, description: "Read it" } }],
      held: read.held,
    },
    { text: ANSWERED },
  ]);
  await at.start(TASK, "Answer Lena.", repo.id, where);
  const call = (action: string, input: unknown) =>
    integrations.call(
      { kind: "task", taskId: TASK },
      "Google",
      action,
      input,
      "Lena asked for an answer about her invoice.",
    );
  const id = google.deliver(LENA);
  if (attach) {
    const saved = await call("save_attachment", { id, part: "1" });
    expect(saved.refused, saved.text).toBeUndefined();
  }
  const message = await call("read_message", { id });
  expect(message.text).toContain(LENA.subject);
  writeFileSync(printed, message.text);
  read.open();
  await expect.poll(() => home.tasks.get(TASK)?.activity).toBe("idle");

  const here = crewmateSessionsDir(home.paths, TASK);
  await expect.poll(() => filesHolding(here, LENA.subject)).not.toEqual([]);
  if (where === "there")
    await expect.poll(() => home.tasks.get(TASK)?.shape?.home_copy?.sha).toBeDefined();
  return {
    at,
    home,
    outsideData,
    here,
    there: at.folders(TASK).sessions,
    handoverHere: join(crewmateTempDir(home.paths, TASK), "handover"),
    handoverThere: join(at.folders(TASK).temp, "handover"),
  };
}

type Answered = Awaited<ReturnType<typeof answeredLena>>;

/** The clock passes Google's days, and the minute's pass runs. */
async function pastItsDays({ outsideData }: Answered): Promise<void> {
  ahead += PAST_ITS_DAYS;
  await outsideData.sweep();
}

async function landed({ home }: Answered, on: string): Promise<void> {
  await expect
    .poll(() => home.tasks.get(TASK)?.shape?.computer_move, { timeout: 15_000 })
    .toBeUndefined();
  expect(home.tasks.get(TASK)?.deviceId ?? RUNS_ON_THIS_MAC).toBe(on);
}

/** The computer drops out of reach and the captain moves its task here from what this Mac holds. */
async function movedHomeWhileAway(world: Answered): Promise<void> {
  const { at, home } = world;
  await home.drop();
  await expect.poll(() => home.devices.inReach(at.deviceId)).toBe(false);
  model([{ text: "Carrying on here." }]);
  const { moves } = home.supervisor;
  const asked = await moves.requestComputerMove(TASK, RUNS_ON_THIS_MAC, "captain", [], true);
  expect(asked.ok, JSON.stringify(asked)).toBe(true);
  await landed(world, RUNS_ON_THIS_MAC);
  await expect.poll(() => home.tasks.get(TASK)?.activity).toBe("idle");
}

const UNMERGED = "made-up unmerged work, nowhere else";

const left = ({ home }: Answered) => home.tasks.get(TASK)?.shape?.away_copies?.[0];

async function computerIsBack(world: Answered): Promise<void> {
  await world.home.listen();
  await expect.poll(() => left(world)?.kept, { timeout: 15_000 }).toBeDefined();
}

/** A closed task's folder as a move sets one aside under `data`, holding expired words. */
function setAside(data: string, sessions: string): string {
  const aside = join(data, "moved-away", "move-1", "crewmates", "t-closed");
  cpSync(sessions, join(aside, "sessions"), { recursive: true });
  mkdirSync(join(aside, "temp", "handover"), { recursive: true });
  writeFileSync(join(aside, "temp", "handover", "0123456789abcdef-invoice-2214.pdf"), "made-up 1");
  writeFileSync(join(aside, "temp", "unmerged.txt"), UNMERGED);
  return aside;
}

/** Every file under each root, by path, with its bytes. */
function bytesOf(...roots: string[]): Record<string, string> {
  const all: Record<string, string> = {};
  for (const root of roots)
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true }))
      if (entry.isFile()) {
        const path = join(entry.parentPath, entry.name);
        all[path] = readFileSync(path).toString("base64");
      }
  return all;
}

it.each([
  ["once it is past its days", pastItsDays],
  ["on the captain's delete", ({ outsideData }: Answered) => outsideData.deleteNow()],
] as const)(
  "leaves set-aside task folders and the words in a left copy as they were, and cleans the record here, %s",
  async (_when, due) => {
    const world = await answeredLena("there", false);
    const { at, home, here, there } = world;
    await movedHomeWhileAway(world);
    const asideThere = setAside(dirname(at.dataDir), there);
    const asideHere = setAside(home.paths.userData, here);
    await computerIsBack(world);
    const copy = dirname(there);
    writeFileSync(join(at.folders(TASK).temp, "unmerged.txt"), UNMERGED);
    for (const folder of [asideHere, asideThere, copy])
      expect(filesHolding(folder, LENA.subject)).not.toEqual([]);
    const before = bytesOf(asideHere, asideThere, copy);

    await due(world);

    expect(filesHolding(here, LENA.subject)).toEqual([]);
    expect(filesHolding(here, NOTE)).not.toEqual([]);
    expect(bytesOf(asideHere, asideThere, copy)).toEqual(before);
  },
);

it.each([
  ["once it is past its days", pastItsDays],
  ["on the captain's delete", ({ outsideData }: Answered) => outsideData.deleteNow()],
] as const)(
  "still removes a saved attachment from a left copy, and no unmerged file or set-aside folder, %s",
  async (_when, due) => {
    const world = await answeredLena("there");
    const { at, home, here, there, handoverThere } = world;
    await movedHomeWhileAway(world);
    const asideThere = setAside(dirname(at.dataDir), there);
    const asideHere = setAside(home.paths.userData, here);
    await computerIsBack(world);
    const unmerged = join(at.folders(TASK).temp, "unmerged.txt");
    writeFileSync(unmerged, UNMERGED);
    expect(readdirSync(handoverThere)).toHaveLength(1);
    const before = bytesOf(asideHere, asideThere);

    await due(world);

    expect(readdirSync(handoverThere)).toEqual([]);
    expect(readFileSync(unmerged, "utf8")).toBe(UNMERGED);
    expect(filesHolding(here, LENA.subject)).toEqual([]);
    expect(bytesOf(asideHere, asideThere)).toEqual(before);
  },
);

/** The files under `root` that hold `text`, by their path in it. */
function filesHolding(root: string, text: string): string[] {
  mkdirSync(root, { recursive: true });
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => readFileSync(path, "utf8").includes(text))
    .map((path) => relative(root, path));
}
