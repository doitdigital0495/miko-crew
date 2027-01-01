import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { giveToAnother, takeBack } from "../../../tests/helpers/anothersFolders";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { RecordCopy } from "../placed/recordCopy";
import { removeAll } from "../removeWhole";
import {
  ANTIGRAVITY_FOLDER,
  claimAntigravityHome,
  SHARED_STAGING,
  STAGED_FOLDER,
} from "../session/stagingFolders";
import { PlacedTasks } from "./placedTasks";

// The resource sample reads the open tasks from memory, not from every
// task folder's state on each sample (INF-9323's plan, part
// open-tasks-in-memory).
describe("PlacedTasks open tasks", () => {
  const state = { turn: 3, seq: 41, kept: 41 };

  it("leaves out a task once its conversation is saved closed", () => {
    const tasks = new PlacedTasks(scratchDir("placed-open-close-"));
    tasks.writeState("a1b2c3d4", { ...state, closed: false });
    tasks.writeState("e5f6a7b8", { ...state, closed: false });
    expect(tasks.open()).toEqual(["a1b2c3d4", "e5f6a7b8"]);

    tasks.writeState("a1b2c3d4", { ...state, closed: true });

    expect(tasks.open()).toEqual(["e5f6a7b8"]);
  });

  it("adds a task whose folder it makes after the first read, and drops a removed one", async () => {
    const tasks = new PlacedTasks(scratchDir("placed-open-new-"));
    tasks.writeState("a1b2c3d4", { ...state, closed: false });
    expect(tasks.open()).toEqual(["a1b2c3d4"]);

    tasks.ensure("c9d0e1f2");
    expect(tasks.open()).toEqual(["a1b2c3d4", "c9d0e1f2"]);

    await tasks.remove("a1b2c3d4");
    expect(tasks.open()).toEqual(["c9d0e1f2"]);
  });

  it("keeps a closed task out when its folder is written again, until its folder is removed", async () => {
    const tasks = new PlacedTasks(scratchDir("placed-open-closed-"));
    tasks.writeState("a1b2c3d4", { ...state, closed: true });
    expect(tasks.open()).toEqual([]);

    tasks.ensure("a1b2c3d4");
    tasks.applied("a1b2c3d4", "order-1", { ok: true });
    expect(tasks.open()).toEqual([]);

    await tasks.remove("a1b2c3d4");
    tasks.ensure("a1b2c3d4");
    expect(tasks.open()).toEqual(["a1b2c3d4"]);
  });

  it("rebuilds the open tasks from the folders at a restart", () => {
    const dataDir = scratchDir("placed-open-restart-");
    const before = new PlacedTasks(dataDir);
    before.writeState("a1b2c3d4", { ...state, closed: true });
    before.writeState("e5f6a7b8", { ...state, closed: false });
    before.ensure("c9d0e1f2");
    expect(before.open()).toEqual(["c9d0e1f2", "e5f6a7b8"]);
    // Another run's writes after this one first read: only a restart sees them.
    writeFileSync(
      join(before.folders("e5f6a7b8").root, "state.json"),
      `${JSON.stringify({ ...state, closed: true })}\n`,
    );

    const after = new PlacedTasks(dataDir);

    expect(after.open()).toEqual(["c9d0e1f2"]);
  });
});

// The rule: after any order of making a task's folder, saving its state
// (never reopening a closed one), removing it, the first read and a
// restart, the open tasks are exactly the task folders on disk whose saved
// state is not closed. Writing an order into a folder (`applied`) makes the
// folder by the same path a save does, and syncs each line to disk, which
// costs milliseconds; the closed-task example above covers it.
describe("PlacedTasks open tasks, every order of events", () => {
  const TASKS = ["a1b2c3d4", "e5f6a7b8"] as const;
  type Task = (typeof TASKS)[number];
  type Step =
    | { kind: "ensure" | "save-open" | "save-closed" | "remove"; task: Task }
    | { kind: "read" }
    | { kind: "restart" };
  const STEPS: Step[] = [
    ...TASKS.flatMap((task) =>
      (["ensure", "save-open", "save-closed", "remove"] as const).map((kind) => ({
        kind,
        task,
      })),
    ),
    { kind: "read" },
    { kind: "restart" },
  ];
  const BOUND = 3;
  const state = { turn: 1, seq: 1, kept: 1 };

  it(`keeps the open tasks equal to the folders not saved closed, for every order of up to ${BOUND} steps over two tasks`, async () => {
    const root = scratchDir("placed-open-orders-");
    let cases = 0;
    const run = async (steps: Step[]) => {
      const dataDir = join(root, String(cases++));
      let tasks = new PlacedTasks(dataDir);
      // The test's own record of each task: whether its folder is there, and whether saved closed.
      const folder = new Map<Task, boolean>();
      const closed = new Map<Task, boolean>();
      for (const step of steps) {
        if (step.kind === "read") tasks.open();
        else if (step.kind === "restart") tasks = new PlacedTasks(dataDir);
        else if (step.kind === "ensure") {
          tasks.ensure(step.task);
          folder.set(step.task, true);
        } else if (step.kind === "save-open") {
          tasks.writeState(step.task, { ...state, closed: false });
          folder.set(step.task, true);
        } else if (step.kind === "save-closed") {
          tasks.writeState(step.task, { ...state, closed: true });
          folder.set(step.task, true);
          closed.set(step.task, true);
        } else {
          await tasks.remove(step.task);
          folder.set(step.task, false);
          closed.set(step.task, false);
        }
      }
      const expected = TASKS.filter((task) => folder.get(task) && !closed.get(task));
      expect(
        tasks.open(),
        steps.map((step) => ("task" in step ? `${step.kind} ${step.task}` : step.kind)).join(", "),
      ).toEqual(expected);
    };
    const extend = async (steps: Step[], closedNow: Set<Task>) => {
      const last = steps.at(-1)?.kind;
      // The check itself reads, so an order ending in a read is the same case as one without it.
      if (last !== "read") await run(steps);
      if (steps.length === BOUND) return;
      for (const step of STEPS) {
        // A closed conversation opens no more: no save reopens it while its folder stays.
        if (step.kind === "save-open" && closedNow.has(step.task)) continue;
        // A restart before anything, and a second read or restart in a row, change nothing.
        if (step.kind === "restart" && (last === undefined || last === "restart")) continue;
        if (step.kind === "read" && last === "read") continue;
        // The two tasks are interchangeable: each order counts once, with the first task first.
        if ("task" in step && step.task === TASKS[1] && !steps.some((done) => "task" in done))
          continue;
        const next = new Set(closedNow);
        if (step.kind === "save-closed") next.add(step.task);
        if (step.kind === "remove") next.delete(step.task);
        await extend([...steps, step], next);
      }
    };
    await extend([], new Set());
    expect(cases).toBe(416);
  });
});

// Goal (SCR-1779 parts 2 and 3): stop copying staged folders from work
// computers to home, and remove staged/ and antigravity/ on close there
// without following symlinks or touching .jsonl transcripts.
describe("PlacedTasks session copy and close-time session cleanup", () => {
  it("never sends staged or legacy shared staging folders or symlinks in copy, and cleans staged and antigravity on removeOwnedTemp", async () => {
    const root = scratchDir("placed-staged-copy-");
    const tasks = new PlacedTasks(join(root, "work"));
    const folders = tasks.ensure("a1b2c3d4");
    const externalToken = join(root, "external-token");
    writeFileSync(externalToken, "oauth-secret");

    writeFileSync(join(folders.sessions, "s1.jsonl"), '{"type":"session"}\n');
    mkdirSync(join(folders.sessions, STAGED_FOLDER, "u1", "runbook-skills"), { recursive: true });
    writeFileSync(join(folders.sessions, STAGED_FOLDER, "u1", "runbook-skills", "a.md"), "skill");
    for (const legacy of SHARED_STAGING) {
      mkdirSync(join(folders.sessions, legacy), { recursive: true });
      writeFileSync(join(folders.sessions, legacy, "old.md"), "legacy");
    }
    const agyCli = join(folders.sessions, ANTIGRAVITY_FOLDER, "antigravity-cli");
    mkdirSync(agyCli, { recursive: true });
    writeFileSync(join(agyCli, "conv.pb"), "cache");
    symlinkSync(externalToken, join(agyCli, "antigravity-oauth-token"));
    symlinkSync(externalToken, join(folders.sessions, "linked.jsonl"));

    const copied = await tasks.copy("a1b2c3d4", []);
    const names = copied.files.map((file) => file.name);
    expect(names).toContain("s1.jsonl");
    expect(names.some((name) => name.startsWith(`${STAGED_FOLDER}/`))).toBe(false);
    for (const legacy of SHARED_STAGING) {
      expect(names.some((name) => name.startsWith(`${legacy}/`))).toBe(false);
    }
    expect(names).not.toContain("linked.jsonl");
    expect(names.some((name) => name.endsWith("antigravity-oauth-token"))).toBe(false);

    const releaseAgy = claimAntigravityHome(join(folders.sessions, ANTIGRAVITY_FOLDER));
    try {
      const heldResult = await tasks.removeOwnedTemp("a1b2c3d4");
      expect(heldResult.status).toBe("pending");
      expect(existsSync(join(folders.sessions, STAGED_FOLDER))).toBe(false);
      expect(existsSync(join(folders.sessions, ANTIGRAVITY_FOLDER))).toBe(true);
    } finally {
      releaseAgy();
    }

    const doneResult = await tasks.removeOwnedTemp("a1b2c3d4");
    expect(doneResult.status).not.toBe("pending");
    expect(existsSync(join(folders.sessions, STAGED_FOLDER))).toBe(false);
    for (const legacy of SHARED_STAGING) {
      expect(existsSync(join(folders.sessions, legacy))).toBe(false);
    }
    expect(existsSync(join(folders.sessions, ANTIGRAVITY_FOLDER))).toBe(false);
    expect(readFileSync(join(folders.sessions, "s1.jsonl"), "utf8")).toBe('{"type":"session"}\n');
    expect(readFileSync(externalToken, "utf8")).toBe("oauth-secret");
  });

  it("RecordCopy remembers skipped staged offsets from an older work computer across orders and copies without writing them", async () => {
    const homeDir = join(scratchDir("record-copy-older-worker-"), "sessions");
    mkdirSync(homeDir, { recursive: true });
    const receivedFrom: { name: string; offset: number }[][] = [];
    const copy = new RecordCopy(
      {
        task: "a1b2c3d4",
        deviceId: "worker-1",
        devices: {
          inReach: () => true,
          version: () => ({ contract: "8.0.0" }),
          async askCopy(
            this: { ask: (device: string, channel: string, args: unknown[]) => unknown },
            device: string,
            order: () => Promise<unknown[]>,
          ) {
            return this.ask(device, "miko:session:copy", await order());
          },
          ask: async (_device: string, _channel: string, args: unknown[]) => {
            const [{ from }] = args as [{ from: { name: string; offset: number }[] }];
            receivedFrom.push(from);
            const hasStaged = from.some(
              (entry) =>
                entry.name === `${STAGED_FOLDER}/u1/runbook-skills/a.md` && entry.offset === 5,
            );
            if (!hasStaged) {
              return {
                files: [
                  {
                    name: `${STAGED_FOLDER}/u1/runbook-skills/a.md`,
                    size: 5,
                    offset: 0,
                    data: Buffer.from("skill").toString("base64"),
                  },
                ],
                more: true,
              };
            }
            const hasTranscript = from.some(
              (entry) => entry.name === "s1.jsonl" && entry.offset === 19,
            );
            return {
              files: hasTranscript
                ? []
                : [
                    {
                      name: "s1.jsonl",
                      size: 19,
                      offset: 0,
                      data: Buffer.from('{"type":"session"}\n').toString("base64"),
                    },
                  ],
              more: false,
            };
          },
        } as never,
        now: () => 1_000,
        log: () => {},
        following: () => true,
        callOpen: () => false,
      },
      homeDir,
    );

    await copy.copy();
    await copy.copy();
    expect(receivedFrom).toHaveLength(3);
    expect(receivedFrom[1]).toContainEqual({
      name: `${STAGED_FOLDER}/u1/runbook-skills/a.md`,
      offset: 5,
    });
    expect(receivedFrom[2]).toContainEqual({
      name: `${STAGED_FOLDER}/u1/runbook-skills/a.md`,
      offset: 5,
    });
    expect(existsSync(join(homeDir, STAGED_FOLDER))).toBe(false);
    expect(readFileSync(join(homeDir, "s1.jsonl"), "utf8")).toBe('{"type":"session"}\n');
  });
});

// #1997: a work computer's copy home walked each session's staged skill
// links into whole skill folders, and a closed task kept its staged skills
// there for good.
describe("PlacedTasks staged skills", () => {
  const state = { turn: 3, seq: 41, kept: 41 };

  /** A task whose record holds a transcript, one session's linked skills and an earlier version's shared folder. */
  function staged(tasks: PlacedTasks, task: string) {
    const skill = scratchDir("placed-staged-skill-");
    writeFileSync(join(skill, "SKILL.md"), "the project's own skill");
    const sessions = tasks.ensure(task).sessions;
    writeFileSync(join(sessions, "session-1.jsonl"), '{"type":"user"}\n');
    mkdirSync(join(sessions, "staged", "session-1", "project-skills"), { recursive: true });
    symlinkSync(skill, join(sessions, "staged", "session-1", "project-skills", "design"));
    writeFileSync(join(sessions, "staged", "session-1", "manifest.json"), "{}");
    mkdirSync(join(sessions, "runbook-skills"), { recursive: true });
    writeFileSync(join(sessions, "runbook-skills", "SKILL.md"), "an earlier version's runbook");
    return { sessions, skill };
  }

  it("sends the record home without the skills its sessions staged when the home asks so", async () => {
    const tasks = new PlacedTasks(scratchDir("placed-staged-copy-"));
    staged(tasks, "a1b2c3d4");
    const names = async (withoutStaged: boolean) =>
      (await tasks.copy("a1b2c3d4", [], { withoutStaged })).files.map((file) => file.name);
    expect(await names(true)).toEqual(["session-1.jsonl"]);
    // Staged skills stay here for an older home too, which asks as before.
    expect(await names(false)).toEqual(["session-1.jsonl"]);
  });

  it.each([
    { kept: "deleted", keep: undefined },
    {
      kept: "kept longer",
      keep: { key: "INF-1", title: "Footer colors", closedAt: 1, until: null, at: 1 },
    },
  ])(
    "removes a closed task's staged skills with its leftovers $kept, never what they link to",
    async ({ keep }) => {
      const tasks = new PlacedTasks(scratchDir("placed-staged-clean-"));
      const { sessions, skill } = staged(tasks, "a1b2c3d4");
      tasks.writeState("a1b2c3d4", { ...state, closed: true });
      await tasks.removeLeftovers("a1b2c3d4", keep);
      expect(readdirSync(sessions).sort()).toEqual(["session-1.jsonl", "staged"]);
      expect(readdirSync(join(sessions, "staged"))).toEqual([]);
      expect(readdirSync(skill)).toEqual(["SKILL.md"]);
    },
  );
});

// INF-18986: a folder a build left read-only, as Go leaves its module cache, stayed on a computer
// that runs work for good, or kept the task's temporary folder there at every try.
describe.each([
  { left: "in them", readOnly: ["go", "rivet@v1.2.0"] },
  { left: "at their top", readOnly: [] },
])("PlacedTasks with folders read-only $left", ({ readOnly }) => {
  const TASK = "a1b2c3d4";
  const KEEP = { key: "HUL-1", title: "Rivet the hull", closedAt: 1, until: null, at: 1 };

  function worked() {
    const dataDir = scratchDir("placed-read-only-");
    onTestFinished(() => void removeAll(dataDir));
    const tasks = new PlacedTasks(dataDir);
    const { root, temp, evidence } = tasks.ensure(TASK);
    for (const folder of [temp, evidence]) {
      mkdirSync(join(folder, "go", "rivet@v1.2.0"), { recursive: true });
      writeFileSync(join(folder, "go", "rivet@v1.2.0", "rivet.go"), "package rivet\n");
      chmodSync(join(folder, ...readOnly), 0o555);
    }
    tasks.writeState(TASK, { turn: 1, seq: 1, kept: 1, closed: true });
    const trash = () => readdirSync(join(dataDir, "worktree-trash"));
    return { tasks, root, temp, evidence, trash };
  }

  it("deletes the temporary folder at the close and the leftovers after it", async () => {
    const { tasks, temp, evidence, trash } = worked();
    expect((await tasks.removeOwnedTemp(TASK)).status).toBe("removed");
    expect((await tasks.removeLeftovers(TASK)).removedFiles).toContain("evidence");
    expect([temp, evidence].filter((folder) => existsSync(folder))).toEqual([]);
    expect(trash()).toEqual([]);
  });

  it("moves them apart to keep, and deletes them at the Remove", async () => {
    const { tasks, temp, evidence, trash } = worked();
    expect(await tasks.removeOwnedTemp(TASK, KEEP)).toMatchObject({ kept: true });
    expect((await tasks.removeLeftovers(TASK, KEEP)).keptFiles).toContain("evidence");
    expect([temp, evidence].filter((folder) => existsSync(folder))).toEqual([]);
    const answer = await tasks.kept.answer([{ closedBy: null, keptBy: 2 }]);
    expect(answer).toMatchObject({ tasks: [], removed: [{ task: TASK, key: "HUL-1" }] });
    expect(answer.refused).toBeUndefined();
    expect(trash()).toEqual([]);
  });

  it("deletes the task's folder whole once its home no longer records it", async () => {
    const { tasks, root } = worked();
    await tasks.remove(TASK);
    expect(existsSync(root)).toBe(false);
  });
});

// INF-18986's review: "the person's own read-only folders beside it stay at every try".
it("removes a task's read-only folders beside one another account owns, says what stayed, and finishes at a later try", async () => {
  const dataDir = scratchDir("placed-another-");
  onTestFinished(() => void removeAll(dataDir));
  onTestFinished(() => takeBack(dataDir));
  const tasks = new PlacedTasks(dataDir);
  const { root, work } = tasks.ensure("a1b2c3d4");
  for (const name of ["cache", "database", "vendor"]) {
    mkdirSync(join(work, name));
    writeFileSync(join(work, name, `${name}.bin`), "48 rivets\n");
  }
  chmodSync(join(work, "cache"), 0o555);
  giveToAnother(join(work, "database"));
  chmodSync(join(work, "vendor"), 0o555);
  const files = () =>
    (readdirSync(root, { recursive: true }) as string[]).filter((name) => name.endsWith(".bin"));

  await expect(tasks.remove("a1b2c3d4")).rejects.toThrow("database.bin");
  expect(files()).toEqual([join("work", "database", "database.bin")]);
  expect(tasks.open()).toEqual(["a1b2c3d4"]);

  takeBack(dataDir);
  await tasks.remove("a1b2c3d4");
  expect(existsSync(root)).toBe(false);
  expect(tasks.open()).toEqual([]);
});
