import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claudeConversation, writeConversation } from "../../../tests/helpers/savedConversation";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { ClaudeTranscriptLookup, carryTranscript } from "../claude/claudeTranscript";
import { appPathsFor, crewmateSessionsDir } from "../paths";
import { openInMemoryDatabase } from "../storage/db";
import { holdUnpacked, packConversation } from "../storage/packedSession";
import { WorkspaceService } from "../workspace/workspaceService";
import { ClientCopies } from "./clientCopies";
import { CLOSED_TASK_FILES_KEPT_MS, ClosedTaskFiles } from "./closedTaskFiles";
import { seedTask } from "./seedTask";
import { TaskService } from "./taskService";

/**
 * The ask: "Miko Crew itself removes the agent program's own copy of a closed
 * task's conversation 7 days after the task closed, only when Miko Crew holds
 * the same conversation whole (compared byte for byte), and never for an open
 * or failed task that can resume or one an open task builds on"
 * (docs/task-retention.md, "The Claude client's own copy").
 */

const SESSION = "b0cd136b-1ae0-4fc3-b4e1-3c8a17807411";
const WORK = "/work/footer";

function computer() {
  const home = scratchDir("client-copies-");
  const terminalFolder = join(home, ".claude");
  const accountFolder = join(home, ".claude-infinitary-1a2b3c4d");
  const sessions = join(home, "sessions");
  mkdirSync(sessions, { recursive: true });
  const copies = new ClientCopies({ folders: () => [], terminalFolder, log: () => {} });
  const record = join(sessions, `${SESSION}.jsonl`);
  /** The client's transcript in one of its folders, with what it keeps beside it. */
  const client = (folder: string, text: string) => {
    const lookup = new ClaudeTranscriptLookup(folder, WORK);
    const path = lookup.expectedPath(SESSION);
    writeConversation(path, text);
    const beside = join(path.replace(/\.jsonl$/, ""), "subagents", "agent-1.jsonl");
    writeConversation(beside, "{}\n");
    return { path, beside };
  };
  return { home, terminalFolder, accountFolder, sessions, record, copies, client };
}

const conversation = claudeConversation(SESSION, 80);

describe("the client's copy of a recorded conversation", () => {
  it.each(["plain", "packed"])("goes when the %s record holds it byte for byte", async (form) => {
    const at = computer();
    writeConversation(at.record, conversation);
    const own = at.client(at.terminalFolder, conversation);
    // A conversation moved to this account left a shorter copy in the other folder.
    const left = at.client(at.accountFolder, claudeConversation(SESSION, 30));
    if (form === "packed") await packConversation(at.record, () => true);

    const done = await at.copies.remove(at.sessions, () => true);

    expect(done).toMatchObject({ removed: 2, again: false });
    expect(done.bytes).toBe(
      Buffer.byteLength(conversation) + Buffer.byteLength(claudeConversation(SESSION, 30)),
    );
    expect(existsSync(own.path)).toBe(false);
    expect(existsSync(left.path)).toBe(false);
    // The app holds no copy of what the client keeps beside a transcript.
    expect(existsSync(own.beside)).toBe(true);
  });

  it.each([
    ["differs by one byte", (text: string) => text.replace("I check part 40.", "I check part 4O.")],
    ["holds more than the record", (text: string) => `${text}{"type":"user"}\n`],
  ])("stays when it %s", async (_, change) => {
    const at = computer();
    writeConversation(at.record, conversation);
    const own = at.client(at.terminalFolder, change(conversation));

    expect(await at.copies.remove(at.sessions, () => true)).toMatchObject({ removed: 0 });
    expect(readFileSync(own.path, "utf8")).toBe(change(conversation));
  });

  it("stays when the app has only the sidecar of that conversation", async () => {
    const at = computer();
    writeConversation(at.record, conversation);
    writeFileSync(join(at.sessions, `${SESSION}.served.jsonl`), '{"kind":"served"}\n');
    const own = at.client(at.terminalFolder, conversation);
    rmSync(at.record);

    await at.copies.remove(at.sessions, () => true);
    expect(existsSync(own.path)).toBe(true);
  });

  it("stays, to be asked again, when it changed after the comparison or the task is in use", async () => {
    const at = computer();
    writeConversation(at.record, conversation);
    const own = at.client(at.terminalFolder, conversation);

    // `may` is asked between the comparison and the removal, where a late write can land.
    const done = await at.copies.remove(at.sessions, () => {
      appendFileSync(own.path, '{"type":"user"}\n');
      return true;
    });
    expect(done).toMatchObject({ removed: 0, again: true });
    expect(existsSync(own.path)).toBe(true);

    writeFileSync(own.path, conversation);
    expect(await at.copies.remove(at.sessions, () => false)).toMatchObject({
      removed: 0,
      again: true,
    });
    expect(existsSync(own.path)).toBe(true);
  });

  // Today's resume behaviour, which removing the copy leans on: nothing of the conversation is lost.
  it("comes back from the packed record, byte for byte, when the conversation is opened again", async () => {
    const at = computer();
    writeConversation(at.record, conversation);
    const own = at.client(at.terminalFolder, conversation);
    await packConversation(at.record, () => true);
    await at.copies.remove(at.sessions, () => true);
    expect(existsSync(own.path)).toBe(false);

    const { ready, release } = holdUnpacked(at.sessions);
    await ready;
    const lookup = new ClaudeTranscriptLookup(at.terminalFolder, WORK);
    expect(await carryTranscript(lookup, [], WORK, SESSION, at.record)).toBe(true);
    release();
    expect(readFileSync(own.path, "utf8")).toBe(conversation);
  });
});

describe("the home's pass over closed tasks", () => {
  function home() {
    const at = computer();
    const paths = appPathsFor(at.home);
    let now = 100 * CLOSED_TASK_FILES_KEPT_MS;
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => now, strict: true });
    const workspace = new WorkspaceService(paths, { pool: false, deleteTree: async () => {} });
    const held = new Set<string>();
    const files = new ClosedTaskFiles({
      paths,
      tasks,
      deleteInBackground: (dir) => workspace.deleteInBackground(dir),
      now: () => now,
      clientCopies: { copies: at.copies, held: (id) => held.has(id) },
    });
    return {
      tasks,
      held,
      files,
      later: (ms: number) => {
        now += ms;
      },
      /** A task with one recorded conversation and the client's copy of it. */
      task: (id: string, status: "cancelled" | "running" | "interrupted") => {
        seedTask(tasks, { id, title: id, status });
        const session = `${id}-0000-4000-8000-000000000000`;
        writeConversation(join(crewmateSessionsDir(paths, id), `${session}.jsonl`), conversation);
        const path = new ClaudeTranscriptLookup(at.terminalFolder, WORK).expectedPath(session);
        writeConversation(path, conversation);
        return path;
      },
    };
  }

  it("removes it seven days after the close, and never for a task that can still resume", async () => {
    const { task, files, later } = home();
    const closed = task("c1050000", "cancelled");
    const open = task("0be00000", "running");
    const failed = task("fa110000", "interrupted");

    later(CLOSED_TASK_FILES_KEPT_MS - 1);
    await files.sweep();
    expect(existsSync(closed)).toBe(true);

    later(1);
    await files.sweep();
    expect(existsSync(closed)).toBe(false);
    later(10 * CLOSED_TASK_FILES_KEPT_MS);
    await files.sweep();
    expect(existsSync(open)).toBe(true);
    expect(existsSync(failed)).toBe(true);
  });

  it("keeps it while an open task builds on the closed one, and removes it once that one closes", async () => {
    const { tasks, task, files, later } = home();
    const basis = task("ba515000", "cancelled");
    seedTask(tasks, {
      id: "next0000",
      title: "next",
      status: "running",
      shape: { kind: "implement", basis: "ba515000" },
    });
    later(CLOSED_TASK_FILES_KEPT_MS);
    await files.sweep();
    expect(existsSync(basis)).toBe(true);

    tasks.close("next0000", { status: "dropped", reason: "cancelled", actor: "captain" });
    await files.sweep();
    expect(existsSync(basis)).toBe(false);
  });

  it("leaves one whose conversation is held now, and takes it at a later pass", async () => {
    const { task, files, held, later } = home();
    const copy = task("4e1d0000", "cancelled");
    held.add("4e1d0000");
    later(CLOSED_TASK_FILES_KEPT_MS);
    await files.sweep();
    expect(existsSync(copy)).toBe(true);

    held.clear();
    await files.sweep();
    expect(existsSync(copy)).toBe(false);
  });
});
