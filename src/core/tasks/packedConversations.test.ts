import { existsSync, readdirSync, readFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  claudeConversation,
  piConversation,
  writeConversation,
} from "../../../tests/helpers/savedConversation";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { PlacedTasks } from "../helper/placedTasks";
import { appPathsFor, crewmateSessionsDir } from "../paths";
import { openInMemoryDatabase } from "../storage/db";
import { homeClosedTasks, PACK_AFTER_MS, PackedConversations } from "./packedConversations";
import { seedTask } from "./seedTask";
import { TaskService } from "./taskService";

/**
 * The ask: "Compress the conversation files (.jsonl) of closed tasks, so the
 * home computer's disk stops filling with them": only a closed task's, and
 * never one still in use.
 */

const SESSION = "b0cd136b-1ae0-4fc3-b4e1-3c8a17807411";
const DAY = 24 * 60 * 60 * 1000;

function home() {
  const paths = appPathsFor(scratchDir("packed-conversations-"));
  let now = 100 * DAY;
  const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => now, strict: true });
  const held = new Set<string>();
  const conversations = new PackedConversations({
    closed: homeClosedTasks(tasks),
    sessionsDir: (id) => crewmateSessionsDir(paths, id),
    held: (id) => held.has(id),
    now: () => now,
    log: () => {},
    warn: () => {},
  });
  const sessions = (id: string) => crewmateSessionsDir(paths, id);
  return {
    tasks,
    held,
    conversations,
    sessions,
    files: (id: string) => readdirSync(sessions(id)).sort(),
    later: (ms: number) => {
      now += ms;
    },
    task: (id: string, status: "cancelled" | "running") => {
      seedTask(tasks, { id, title: id, status });
      writeConversation(join(sessions(id), `${SESSION}.jsonl`), claudeConversation(SESSION, 20));
      writeConversation(join(sessions(id), `${SESSION}.served.jsonl`), '{"kind":"served"}\n');
    },
  };
}

const PACKED = [`${SESSION}.jsonl.zst`, `${SESSION}.served.jsonl`];
const PLAIN = [`${SESSION}.jsonl`, `${SESSION}.served.jsonl`];

describe("the pass over closed tasks' conversations", () => {
  it("packs a closed task's an hour after its close and an open task's never", async () => {
    const { task, conversations, files, later } = home();
    task("closed01", "cancelled");
    task("open0001", "running");
    later(PACK_AFTER_MS - 1);
    await conversations.sweep();
    expect(files("closed01")).toEqual(PLAIN);

    later(1);
    expect(await conversations.sweep()).toMatchObject({ packed: 1, failed: 0 });
    expect(files("closed01")).toEqual(PACKED);
    expect(files("open0001")).toEqual(PLAIN);
  });

  it("waits while a session or a move still holds the conversation", async () => {
    const { task, conversations, files, later, held } = home();
    task("closed01", "cancelled");
    held.add("closed01");
    later(PACK_AFTER_MS);
    await conversations.sweep();
    expect(files("closed01")).toEqual(PLAIN);
    held.clear();
    await conversations.sweep();
    expect(files("closed01")).toEqual(PACKED);
  });

  it("finds within a day a conversation that came to a task closed before", async () => {
    const { task, conversations, files, later, sessions } = home();
    task("closed01", "cancelled");
    later(PACK_AFTER_MS + 1);
    await conversations.sweep();
    writeConversation(join(sessions("closed01"), "2026_01a0.jsonl"), piConversation("01a0", 20));
    later(DAY);
    await conversations.sweep();
    expect(files("closed01")).toEqual(["2026_01a0.jsonl.zst", ...PACKED]);
  });

  it("leaves every conversation whole when it is stopped, and packs none after", async () => {
    const { task, conversations, files, later, sessions } = home();
    task("closed01", "cancelled");
    later(PACK_AFTER_MS);
    const pass = conversations.sweep();
    await conversations.stop();
    await pass;
    await conversations.sweep();
    expect(files("closed01")).toEqual(PLAIN);
    expect(readFileSync(join(sessions("closed01"), `${SESSION}.jsonl`), "utf8")).toBe(
      claudeConversation(SESSION, 20),
    );
  });

  // Agents open a task's conversation by the path its record answers.
  it("lets a task's record name the file as it stands on the disk", async () => {
    const { task, tasks, conversations, later, sessions } = home();
    task("closed01", "cancelled");
    later(PACK_AFTER_MS);
    await conversations.sweep();
    const [session] = tasks.archive.sessions("closed01", {
      dir: sessions("closed01"),
      computer: "the first mate's computer",
    });
    expect(session).toMatchObject({ conversation: SESSION });
    expect(existsSync(session?.file ?? "")).toBe(true);
  });
});

/**
 * INA-771, the ask: "A computer that runs work also compresses the
 * conversations of closed tasks in its own work folder". It holds no task
 * record, only what it saved of each task's conversation (`PlacedTasks`).
 */
describe("the pass on a computer that runs work", () => {
  const STATE = { turn: 3, seq: 41, kept: 41 };

  function worker() {
    const dataDir = scratchDir("packed-conversations-work-");
    const tasks = new PlacedTasks(dataDir);
    const stateFile = (id: string) => join(tasks.folders(id).root, "state.json");
    let now = 100 * DAY;
    return {
      tasks,
      files: (id: string) => readdirSync(tasks.folders(id).sessions).sort(),
      later: (ms: number) => {
        now += ms;
      },
      /** Saves the task's state, dated at this test's clock. */
      save: (id: string, closed: boolean) => {
        const { sessions } = tasks.ensure(id);
        if (!existsSync(join(sessions, `${SESSION}.jsonl`)))
          writeConversation(join(sessions, `${SESSION}.jsonl`), claudeConversation(SESSION, 20));
        tasks.writeState(id, { ...STATE, closed });
        utimesSync(stateFile(id), now / 1000, now / 1000);
      },
      /** A run of its conversations, as each start of the computer makes. */
      pass: (over = tasks) =>
        new PackedConversations({
          closed: over.closed,
          sessionsDir: (id) => over.folders(id).sessions,
          held: () => false,
          now: () => now,
          log: () => {},
          warn: () => {},
        }),
      restarted: () => new PlacedTasks(dataDir),
    };
  }

  it("packs a task's an hour after its close and an open task's never, a restart between", async () => {
    const at = worker();
    at.save("closed01", true);
    at.save("open0001", false);
    at.later(PACK_AFTER_MS - 1);
    await at.pass().sweep();
    expect(at.files("closed01")).toEqual([`${SESSION}.jsonl`]);

    at.later(1);
    expect(await at.pass(at.restarted()).sweep()).toMatchObject({ packed: 1, failed: 0 });
    expect(at.files("closed01")).toEqual([`${SESSION}.jsonl.zst`]);
    expect(at.files("open0001")).toEqual([`${SESSION}.jsonl`]);
  });

  it("leaves a task a later stay opened again, however long ago the earlier one closed", async () => {
    const at = worker();
    at.save("again001", true);
    at.later(30 * DAY);
    at.save("again001", false);
    at.later(PACK_AFTER_MS);
    expect(await at.pass().sweep()).toMatchObject({ packed: 0, failed: 0 });
    expect(at.files("again001")).toEqual([`${SESSION}.jsonl`]);
  });
});
