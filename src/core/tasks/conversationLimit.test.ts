import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claudeConversation, writeConversation } from "../../../tests/helpers/savedConversation";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { appPathsFor, crewmateSessionsDir } from "../paths";
import { openInMemoryDatabase } from "../storage/db";
import { packConversation, readKept } from "../storage/packedSession";
import { startPackedConversations } from "./packedConversations";
import { seedTask } from "./seedTask";
import { TaskService } from "./taskService";

/**
 * The ask (INA-792): past the limit Miko Crew "slims the oldest first until
 * they are below it", "never an open or resumable task, one an open task
 * builds on", "no conversation is removed whole", and "when slimming cannot
 * reach [it], show it and ask; delete nothing".
 */

const SESSION = "b0cd136b-1ae0-4fc3-b4e1-3c8a17807411";
const DAY = 24 * 60 * 60 * 1000;
const OUTPUT_NOTE = "Tool output removed to save disk space";
// Closed in this order, so "built-on" is the oldest of all.
const CLOSED = ["built-on", "oldest", "middle", "newest"];

async function home() {
  const paths = appPathsFor(scratchDir("conversation-limit-"));
  let now = 100 * DAY;
  const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => now, strict: true });
  const file = (id: string) => join(crewmateSessionsDir(paths, id), `${SESSION}.jsonl`);
  const add = async (id: string, status: "cancelled" | "running") => {
    seedTask(tasks, { id, title: id, status });
    writeConversation(file(id), claudeConversation(SESSION, 20));
    await packConversation(file(id), () => true);
  };
  for (const id of CLOSED) {
    await add(id, "cancelled");
    now += DAY;
  }
  await add("running", "running");
  tasks.create({
    id: "follow-up",
    title: "Build on earlier work",
    prompt: "Build on it",
    repoId: null,
    startPolicy: "on-request",
    shape: { kind: "implement", basis: "built-on" },
  });
  // Closed tasks' alone count towards the limit.
  const total = CLOSED.reduce((sum, id) => sum + statSync(`${file(id)}.zst`).size, 0);

  const over: number[] = [];
  const asked: string[][] = [];
  const pass = async (limitBytes: number) => {
    let sweep: ((at: number) => unknown) | undefined;
    const stop = startPackedConversations({
      paths,
      tasks,
      supervisor: { sessions: { conversationHeld: () => false } },
      ticker: {
        now: () => now,
        register: (_name, _everyMs, run) => {
          sweep = run;
          return () => {};
        },
      },
      over: (bytes) => over.push(bytes),
      slimmed: async (ids) => {
        asked.push(ids);
      },
      limitBytes,
    });
    // The pass the start began answers for this one too.
    await sweep?.(now);
    await stop();
  };
  return {
    total,
    over,
    asked,
    pass,
    slimmed: () => [...CLOSED, "running"].filter((id) => readKept(file(id)).includes(OUTPUT_NOTE)),
    files: (id: string) => readdirSync(crewmateSessionsDir(paths, id)).sort(),
  };
}

describe("the limit on closed tasks' packed conversations", () => {
  it("leaves every conversation whole while they fit", async () => {
    const { total, pass, slimmed, over, asked } = await home();
    await pass(total);
    expect(slimmed()).toEqual([]);
    expect(over).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("slims only as many of the oldest as it takes, leaving what open work builds on", async () => {
    const { total, pass, slimmed, over, asked } = await home();
    await pass(total - 1);
    expect(slimmed()).toEqual(["oldest"]);
    expect(over).toEqual([]);
    expect(asked).toEqual([["oldest"]]);
  });

  it("says by how much it stays over once all it may slim is slimmed, and removes none", async () => {
    const { pass, slimmed, over, files } = await home();
    await pass(1);
    expect(slimmed()).toEqual(["oldest", "middle", "newest"]);
    expect(over).toHaveLength(1);
    expect(over[0]).toBeGreaterThan(1);
    for (const id of [...CLOSED, "running"]) expect(files(id)).toContain(`${SESSION}.jsonl.zst`);
  });
});
