import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { tableRowsReadSettled } from "../../../tests/helpers/tableRowsRead";
import {
  ANTIGRAVITY_TOKEN_FILE_NAME,
  ANTIGRAVITY_UNIFIED_TOKEN_FILE_NAME,
  applyAntigravityLink,
} from "../antigravity/antigravityFolder";
import { antigravityCrewHome } from "../antigravity/antigravityHomes";
import { appPathsFor, crewmateSessionsDir } from "../paths";
import { ANTIGRAVITY_FOLDER, claimAntigravityHome, STAGED_FOLDER } from "../session/stagingFolders";
import { openInMemoryDatabase } from "../storage/db";
import { seedTask } from "./seedTask";
import { TaskService } from "./taskService";
import {
  OLDER_TEMP_MARKER_NAME,
  provisionTaskTemp,
  removeOwnedTempFolder,
  TaskTempFiles,
  TEMP_DIR_NAME,
  TEMP_MARKER_NAME,
} from "./taskTemp";

/**
 * The Miko Crew rename (step 8 of FI3-1780's plan): a task's temporary
 * folder is marked with Miko Crew's marker now, and one Firstmate 3000
 * provisioned before the update is still the app's to remove at the close.
 */
describe("a task's temporary folder across the rename", () => {
  it("removes a folder Firstmate 3000 provisioned under its own marker, and marks new ones Miko Crew's", async () => {
    const root = scratchDir("miko-crew-task-temp-");
    const older = join(root, "older");
    mkdirSync(join(older, TEMP_DIR_NAME), { recursive: true });
    writeFileSync(join(older, OLDER_TEMP_MARKER_NAME), "fm3000-temp-v1\n");
    writeFileSync(join(older, TEMP_DIR_NAME, "download.zip"), "bytes");
    provisionTaskTemp(older);
    expect(existsSync(join(older, TEMP_MARKER_NAME))).toBe(false);
    const trash = join(root, "trash");
    const removed: string[] = [];
    const result = await removeOwnedTempFolder(older, trash, "older", (dir) => removed.push(dir));
    expect(result).toEqual({ status: "removed", bytes: 5 });
    expect(readdirSync(older)).toEqual([]);
    expect(removed).toHaveLength(1);

    // A marker that is not the app's, under the older name, is never ownership.
    const foreign = join(root, "foreign");
    mkdirSync(join(foreign, TEMP_DIR_NAME), { recursive: true });
    writeFileSync(join(foreign, OLDER_TEMP_MARKER_NAME), "someone else's\n");
    provisionTaskTemp(foreign);
    expect(existsSync(join(foreign, TEMP_MARKER_NAME))).toBe(false);
    expect(await removeOwnedTempFolder(foreign, trash, "foreign", () => {})).toEqual({
      status: "absent",
      bytes: 0,
    });

    const fresh = join(root, "fresh");
    provisionTaskTemp(fresh);
    expect(readdirSync(fresh).sort()).toEqual([TEMP_MARKER_NAME, TEMP_DIR_NAME].sort());
  });
});

/**
 * A pass reads only the closes since the last one (INF-3032), so a removal
 * its computer could not make yet comes back at the next pass with no close.
 */
describe("closed tasks' temporary folders", () => {
  it("tries a computer's removal again at the next pass, with no new close", async () => {
    const paths = appPathsFor(scratchDir("miko-crew-task-temp-retry-"));
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
    seedTask(tasks, { id: "away", title: "away", status: "cancelled", deviceId: "mini" });
    const asked: (string | null | undefined)[] = [];
    let inReach = false;
    const temp = new TaskTempFiles({
      paths,
      tasks,
      deleteInBackground: () => {},
      now: () => 2_000,
      removePlaced: async (record) => {
        asked.push(record.deviceId);
        return inReach
          ? { status: "removed", bytes: 5 }
          : { status: "pending", bytes: 0, reason: "its computer is out of reach" };
      },
    });
    await temp.sweep();
    inReach = true;
    await temp.sweep();
    expect(asked).toEqual(["mini", "mini"]);
    expect(tasks.timeline("away").map((event) => event.text)).toEqual(
      expect.arrayContaining([
        "temporary files kept: its computer is out of reach",
        "temporary files removed, 5 B",
      ]),
    );
  });

  /**
   * Every pass tries each folder it kept again and says why it keeps it
   * once. Finding that earlier note by reading each kept task's whole
   * timeline held the main thread for over a second after a start, on a
   * record with thousands of tasks kept on computers out of reach (INF-5047).
   */
  it("finds a kept folder's earlier note without decoding the task's history", async () => {
    const paths = appPathsFor(scratchDir("miko-crew-task-temp-history-"));
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
    seedTask(tasks, { id: "away", title: "away", status: "cancelled", deviceId: "mini" });
    for (let step = 1; step <= 40; step += 1)
      tasks.note("away", `step ${step} of the work is done`, { news: false });
    const temp = new TaskTempFiles({
      paths,
      tasks,
      deleteInBackground: () => {},
      now: () => 2_000,
      removePlaced: async () => ({
        status: "pending",
        bytes: 0,
        reason: "its computer is out of reach",
      }),
    });
    await temp.sweep();
    const { rows } = await tableRowsReadSettled("task_events", () => temp.sweep());
    // The one row read is the note it found, so it writes no second one.
    expect(rows).toHaveLength(1);
    expect(
      tasks
        .timeline("away")
        .filter((event) => event.text === "temporary files kept: its computer is out of reach"),
    ).toHaveLength(1);
  });
});

/**
 * Finished tasks still had their temporary folders after the close
 * (INA-415), two of them the folder they began with before they moved to
 * another computer.
 * Container storage is `taskTemp.containers.test.ts`.
 */
describe("a closed task's temporary folder that a plain delete leaves behind", () => {
  it("deletes a folder the task made read-only, such as a package cache", async () => {
    const root = scratchDir("miko-crew-task-temp-read-only-");
    const folder = join(root, "task");
    provisionTaskTemp(folder);
    const cache = join(folder, TEMP_DIR_NAME, "cache", "package");
    mkdirSync(cache, { recursive: true });
    writeFileSync(join(cache, "index.js"), "code");
    chmodSync(cache, 0o555);
    const trash = join(root, "trash");
    // Left read-only, here or in the trash, it stops the sweep of old scratch folders at the next run's start.
    onTestFinished(() => {
      const trashed = existsSync(trash) ? readdirSync(trash) : [];
      for (const dir of [cache, ...trashed.map((name) => join(trash, name, "cache", "package"))])
        if (existsSync(dir)) chmodSync(dir, 0o700);
    });
    const deletes: Promise<void>[] = [];
    const removed = await removeOwnedTempFolder(folder, trash, "task", (dir) =>
      deletes.push(rm(dir, { recursive: true, force: true })),
    );
    expect(removed).toEqual({ status: "removed", bytes: 4 });
    await Promise.all(deletes);
    expect(readdirSync(trash)).toEqual([]);
  });

  it("removes the folder a moved task left here once its last computer has answered", async () => {
    const paths = appPathsFor(scratchDir("miko-crew-task-temp-moved-"));
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
    seedTask(tasks, { id: "moved", title: "moved", status: "cancelled", deviceId: "mini" });
    const left = join(paths.crewmatesDir, "moved");
    provisionTaskTemp(left);
    writeFileSync(join(left, TEMP_DIR_NAME, "clone.tar"), "seven b");
    let inReach = false;
    const temp = new TaskTempFiles({
      paths,
      tasks,
      deleteInBackground: () => {},
      now: () => 2_000,
      removePlaced: async () =>
        inReach
          ? { status: "removed", bytes: 5 }
          : { status: "pending", bytes: 0, reason: "its computer is out of reach" },
    });
    await temp.sweep();
    expect(existsSync(join(left, TEMP_DIR_NAME))).toBe(true);
    inReach = true;
    await temp.sweep();
    expect(existsSync(join(left, TEMP_DIR_NAME))).toBe(false);
    await temp.sweep();
    expect(
      tasks
        .timeline("moved")
        .map((event) => event.text)
        .filter((text) => text.startsWith("temporary files")),
    ).toEqual([
      "temporary files kept: its computer is out of reach",
      "temporary files removed, 12 B",
    ]);
  });
});

/**
 * Goal (SCR-1779 parts 1 and 3): on task close, remove `sessions/staged/` and
 * `sessions/antigravity/` without touching `.jsonl` transcripts, symlink
 * targets, open tasks, reopened tasks, or live-held folders.
 */
describe("closed tasks' ephemeral session folders", () => {
  it("removes sessions/staged and sessions/antigravity on close while keeping .jsonl, symlink targets, and open or reopened tasks intact", async () => {
    const root = scratchDir("miko-crew-task-temp-sessions-");
    const paths = appPathsFor(root);
    let now = 1_000;
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => now, strict: true });

    const externalToken = join(root, "external-antigravity-oauth-token");
    writeFileSync(externalToken, "real-token");

    const plantSessions = (taskId: string) => {
      const sessionsDir = join(paths.crewmatesDir, taskId, "sessions");
      mkdirSync(join(sessionsDir, STAGED_FOLDER, "u1", "runbook-skills"), { recursive: true });
      writeFileSync(join(sessionsDir, STAGED_FOLDER, "u1", "runbook-skills", "s.md"), "skill");
      const agyCli = join(sessionsDir, ANTIGRAVITY_FOLDER, "antigravity-cli");
      mkdirSync(agyCli, { recursive: true });
      writeFileSync(join(agyCli, "conv.pb"), "cache");
      symlinkSync(externalToken, join(agyCli, "antigravity-oauth-token"));
      writeFileSync(join(sessionsDir, "transcript.jsonl"), '{"type":"message"}\n');
      return sessionsDir;
    };

    seedTask(tasks, { id: "closed-task", title: "closed", status: "cancelled" });
    const closedSessions = plantSessions("closed-task");

    tasks.create({ id: "open-task", title: "open", prompt: "Work", repoId: null });
    const openSessions = plantSessions("open-task");

    seedTask(tasks, { id: "reopened-task", title: "reopened", status: "cancelled" });
    const reopenedSessions = plantSessions("reopened-task");

    const deletes: Promise<void>[] = [];
    const temp = new TaskTempFiles({
      paths,
      tasks,
      deleteInBackground: (dir) => deletes.push(rm(dir, { recursive: true, force: true })),
      now: () => now,
      leftoversSettled: async (taskId) => {
        // Simulate a task being reopened before close-time cleanup deletes its session folders.
        if (taskId === "reopened-task") {
          tasks.starts.dispatch("reopened-task", {
            workspace: { repoDir: "", worktreeDir: "", branch: "" },
            accountId: null,
            assignee: "crewmate",
          });
        }
      },
    });

    await temp.sweep();
    await Promise.all(deletes);

    // Closed task: staged/ and antigravity/ removed; .jsonl and symlink target kept.
    expect(existsSync(join(closedSessions, STAGED_FOLDER))).toBe(false);
    expect(existsSync(join(closedSessions, ANTIGRAVITY_FOLDER))).toBe(false);
    expect(readFileSync(join(closedSessions, "transcript.jsonl"), "utf8")).toBe(
      '{"type":"message"}\n',
    );
    expect(readFileSync(externalToken, "utf8")).toBe("real-token");

    // Open task: completely untouched.
    expect(existsSync(join(openSessions, STAGED_FOLDER))).toBe(true);
    expect(existsSync(join(openSessions, ANTIGRAVITY_FOLDER))).toBe(true);

    // Reopened task: untouched while open, then cleaned when closed again.
    expect(existsSync(join(reopenedSessions, STAGED_FOLDER))).toBe(true);
    expect(existsSync(join(reopenedSessions, ANTIGRAVITY_FOLDER))).toBe(true);

    now += 5_000;
    tasks.close("reopened-task", { status: "done", reason: "answered", actor: "captain" });
    const releaseAgy = claimAntigravityHome(join(reopenedSessions, ANTIGRAVITY_FOLDER));
    const again = new TaskTempFiles({
      paths,
      tasks,
      deleteInBackground: (dir) => deletes.push(rm(dir, { recursive: true, force: true })),
      now: () => now,
    });
    try {
      await again.sweep();
      await Promise.all(deletes);
      // Staged goes, but live-held Antigravity folder stays while held (and is NOT marked cleared).
      expect(existsSync(join(reopenedSessions, STAGED_FOLDER))).toBe(false);
      expect(existsSync(join(reopenedSessions, ANTIGRAVITY_FOLDER))).toBe(true);
    } finally {
      releaseAgy();
    }
    // Sweeping again with the SAME TaskTempFiles instance retries and removes the released folder.
    await again.sweep();
    await Promise.all(deletes);
    expect(existsSync(join(reopenedSessions, ANTIGRAVITY_FOLDER))).toBe(false);
    expect(readFileSync(join(reopenedSessions, "transcript.jsonl"), "utf8")).toBe(
      '{"type":"message"}\n',
    );
    expect(readFileSync(externalToken, "utf8")).toBe("real-token");
  });
});

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => !lstatSync(join(dir, name)).isDirectory())
    .map((name) => name.split(sep).join("/"))
    .sort();
}

/** An account's token file, outside every task's folder, as an account's own folder keeps it. */
function accountToken(): string {
  const folder = join(scratchDir("miko-crew-task-temp-account-"), "antigravity-cli");
  mkdirSync(folder);
  writeFileSync(join(folder, ANTIGRAVITY_TOKEN_FILE_NAME), "fake-token-of-the-account");
  return join(folder, ANTIGRAVITY_TOKEN_FILE_NAME);
}

function closedTemp(paths: ReturnType<typeof appPathsFor>, tasks: TaskService): TaskTempFiles {
  return new TaskTempFiles({
    paths,
    tasks,
    deleteInBackground: () => {},
    now: () => 2_000,
    removePlaced: async () => ({ status: "absent", bytes: 0 }),
  });
}

/**
 * A work computer's copy of a placed Antigravity task's record brought the
 * account's sign-in home as a plain file, before that computer's copy left
 * it out, and this Mac kept it in the record for good: nothing removed it.
 * The program's own conversations beside it kept Google's and X's words past
 * their days (INF-17920: they "no longer stay in the Antigravity program's
 * own conversation store: in a task's folder, open, closed or set aside").
 * The close removes that folder whole once the task's programs have ended; a
 * run still going in an open task keeps its own.
 */
describe("the Antigravity program's folder in a closed task's record", () => {
  it("goes with the sign-in a work computer's copy brought home, and the app's own record stays", async () => {
    const paths = appPathsFor(scratchDir("miko-crew-task-temp-sign-in-"));
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
    seedTask(tasks, { id: "placed", title: "placed", status: "cancelled", deviceId: "mini" });
    const record = crewmateSessionsDir(paths, "placed");
    const program = join(await antigravityCrewHome(record), "antigravity-cli");
    mkdirSync(join(program, "conversations"), { recursive: true });
    writeFileSync(join(program, ANTIGRAVITY_TOKEN_FILE_NAME), "fake-token-copied-home");
    writeFileSync(join(program, ANTIGRAVITY_UNIFIED_TOKEN_FILE_NAME), "fake-token-copied-home");
    writeFileSync(join(program, "conversations", "c1.pb"), "conversation");
    writeFileSync(join(record, "session-1.jsonl"), '{"type":"user"}\n');

    await closedTemp(paths, tasks).sweep();

    expect(filesUnder(record)).toEqual(["session-1.jsonl"]);
    expect(existsSync(join(record, "antigravity"))).toBe(false);
  });

  // Windows and a user who may write anywhere refuse no removal by a folder's mode.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "goes at a later pass when it could not go at the close",
    async () => {
      const paths = appPathsFor(scratchDir("miko-crew-task-temp-store-"));
      const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
      seedTask(tasks, { id: "closed", title: "closed", status: "cancelled" });
      const record = crewmateSessionsDir(paths, "closed");
      const conversations = join(record, "antigravity/antigravity-cli/conversations");
      mkdirSync(conversations, { recursive: true });
      writeFileSync(join(conversations, "c1.db"), "conversation");
      chmodSync(conversations, 0o500);
      const temp = closedTemp(paths, tasks);

      await temp.sweep();
      chmodSync(conversations, 0o700);
      expect(filesUnder(record)).toEqual(["antigravity/antigravity-cli/conversations/c1.db"]);

      await temp.sweep();
      expect(filesUnder(record)).toEqual([]);
    },
  );

  it.each([
    { kind: "a symbolic link", platform: "linux" },
    { kind: "a hard link", platform: "win32" },
  ] as const)(
    "keeps an open task's sign-in linked as $kind and takes a closed task's link down without following it",
    async ({ platform }) => {
      const paths = appPathsFor(scratchDir("miko-crew-task-temp-sign-in-links-"));
      const tasks = new TaskService({
        db: openInMemoryDatabase(),
        now: () => 1_000,
        strict: true,
      });
      seedTask(tasks, { id: "running", title: "running", status: "running" });
      seedTask(tasks, { id: "closed", title: "closed", status: "cancelled" });
      const account = accountToken();
      const link = async (task: string) => {
        const home = await antigravityCrewHome(crewmateSessionsDir(paths, task));
        const from = join(home, "antigravity-cli", ANTIGRAVITY_TOKEN_FILE_NAME);
        applyAntigravityLink({ from, to: account }, platform);
        return from;
      };
      const running = await link("running");
      const closed = await link("closed");

      await closedTemp(paths, tasks).sweep();

      expect(existsSync(dirname(closed))).toBe(false);
      if (platform === "win32") expect(statSync(running).ino).toBe(statSync(account).ino);
      else expect(readlinkSync(running)).toBe(account);
      expect(readFileSync(account, "utf8")).toBe("fake-token-of-the-account");
    },
  );

  // Earlier versions linked the whole program folder to the account's own,
  // so a name inside it is the account's sign-in itself.
  it("never reaches the account's sign-in through a program folder an earlier version linked", async () => {
    const paths = appPathsFor(scratchDir("miko-crew-task-temp-sign-in-folder-"));
    const tasks = new TaskService({ db: openInMemoryDatabase(), now: () => 1_000, strict: true });
    seedTask(tasks, { id: "closed", title: "closed", status: "cancelled" });
    const account = accountToken();
    const home = await antigravityCrewHome(crewmateSessionsDir(paths, "closed"));
    symlinkSync(join(account, ".."), join(home, "antigravity-cli"), "dir");

    await closedTemp(paths, tasks).sweep();

    expect(readFileSync(account, "utf8")).toBe("fake-token-of-the-account");
  });
});
