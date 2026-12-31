import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  claudeConversation,
  piConversation,
  writeConversation,
} from "../../../tests/helpers/savedConversation";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { appPathsFor, crewmateSessionsDir } from "../paths";
import { openInMemoryDatabase } from "../storage/db";
import { PACK_AFTER_MS, PackedConversations } from "./packedConversations";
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
    paths,
    tasks,
    held: (id) => held.has(id),
    now: () => now,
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
