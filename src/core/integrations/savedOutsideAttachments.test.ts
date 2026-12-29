import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, DAY, NOTE, world } from "../../../tests/helpers/savedOutsideWorld";
import { seedTask } from "../tasks/seedTask";
import { GOOGLE_DATA_FENCE } from ".";

/**
 * A due attachment on the computers its task runs on, moves to or left (`savedOutsideData.test.ts` holds
 * the rest).
 */

afterEach(async () => {
  for (const run of cleanup.splice(0).reverse()) await run();
});

describe("words from outside in saved conversations", () => {
  // INA-522: "its name stays in the record until that computer has really deleted it", also while
  // the task's conversation there is being opened and nothing can be asked of that computer.
  it("keep a due attachment listed while its task's computer could not be asked, and drop it once that computer answers, working or not", async () => {
    const w = await world();
    seedTask(w.tasks, {
      id: "task-3",
      title: "File the invoice there",
      status: "running",
      deviceId: "875ece86-3e09-4c54-a108-15fafad9b31b",
    });
    const there = (await w.crewSaves("task-3", randomBytes(1_024))).split("/").at(-1);
    const listed = () => w.reads.filesOf("task-3").map((entry) => entry.file);
    w.placed.answers.push("unasked", "unasked", "waiting");

    // The captain's delete meets the open: the conversation is counted as one that follows.
    expect(await w.saved.deleteNow()).toEqual({ conversations: 0, waiting: 1 });
    expect(listed()).toEqual([there]);
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(listed()).toEqual([there]);

    // Asked, that computer removes the file first, then answers that its crewmate is working.
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(w.placed.calls.at(-1)).toEqual({ task: "task-3", files: [there] });
    expect(listed()).toEqual([]);
  });

  // INA-532: "When a file from outside is due, or the person deletes outside content, while its
  // task is moving between computers, its name stays in the record until every copy the move made
  // is deleted."
  it("keep a due attachment listed while a local task crosses to another computer, and delete both copies once it arrives", async () => {
    const w = await world();
    const mini = "875ece86-3e09-4c54-a108-15fafad9b31b";
    const localPath = await w.crewSaves("task-1", randomBytes(1_024));
    const file = localPath.split("/").at(-1);
    const listed = () => w.reads.filesOf("task-1").map((entry) => entry.file);

    w.tasks.placement.setComputerMove("task-1", {
      from: RUNS_ON_THIS_MAC,
      to: mini,
      by: "captain",
      at: w.clock.now,
      phase: "moving",
    });

    // Past day 30 during the crossing: nothing is deleted yet (no race with packing) and the name stays.
    w.clock.now += 31 * DAY;
    await w.saved.sweep();
    expect(existsSync(localPath)).toBe(true);
    expect(listed()).toEqual([file]);

    // The captain's delete during the crossing counts it as waiting and keeps the name.
    expect(await w.saved.deleteNow()).toEqual({ conversations: 0, waiting: 1 });
    expect(existsSync(localPath)).toBe(true);
    expect(listed()).toEqual([file]);

    // Once committed on the destination (retiring only this Mac's worktree), the next sweep removes
    // this Mac's original and asks the destination to remove its unpacked copy before dropping the name.
    w.tasks.placement.commitComputerMove("task-1", {
      deviceId: mini,
      repoDir: "",
      worktreeDir: "",
      branch: "miko/task-1",
      move: {
        from: RUNS_ON_THIS_MAC,
        to: mini,
        by: "captain",
        at: w.clock.now,
        phase: "retiring",
      },
      actor: "captain",
      text: "the captain moved it",
    });
    w.placed.answers.push("unchanged");
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(existsSync(localPath)).toBe(false);
    expect(w.placed.calls.at(-1)).toEqual({ task: "task-1", files: [file] });
    expect(listed()).toEqual([]);
  });

  // INA-532: moving back from another computer keeps the name both while work crosses and while
  // the computer it left still keeps its task folder waiting to be retired.
  it("keep a due attachment listed while a placed task crosses back to this Mac and until the old computer is retired", async () => {
    const w = await world();
    const mini = "875ece86-3e09-4c54-a108-15fafad9b31b";
    seedTask(w.tasks, {
      id: "task-3",
      title: "Return to home",
      status: "running",
      deviceId: mini,
    });
    const unpackedHere = await w.crewSaves("task-3", randomBytes(1_024));
    const file = unpackedHere.split("/").at(-1);
    const listed = () => w.reads.filesOf("task-3").map((entry) => entry.file);

    w.tasks.placement.setComputerMove("task-3", {
      from: mini,
      to: RUNS_ON_THIS_MAC,
      by: "captain",
      at: w.clock.now,
      phase: "moving",
    });

    // Scoped provider removal while moving does not call the old computer and keeps the name.
    expect(await w.saved.deleteNow(GOOGLE_DATA_FENCE)).toEqual({ conversations: 0, waiting: 1 });
    expect(w.placed.calls).toEqual([]);
    expect(listed()).toEqual([file]);

    // Committed on this Mac, while the old computer's folder is still retiring: this Mac's copy
    // goes now, but the name stays until the old computer's folder is removed.
    w.tasks.placement.commitComputerMove("task-3", {
      deviceId: null,
      repoDir: "",
      worktreeDir: "",
      branch: "miko/task-3",
      move: {
        from: mini,
        to: RUNS_ON_THIS_MAC,
        by: "captain",
        at: w.clock.now,
        phase: "retiring",
      },
      actor: "captain",
      text: "the captain moved it back",
    });
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(existsSync(unpackedHere)).toBe(false);
    expect(listed()).toEqual([file]);

    // Once the old computer's folder is retired and the move clears, the next sweep drops the name.
    w.tasks.placement.setComputerMove("task-3", null);
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(listed()).toEqual([]);
  });

  // INA-532: an unfinished move in phase undoing may still leave an unpacked copy on a remote
  // destination until undoMovedDestination removes that computer's task folder.
  it("keep a due attachment listed while an unfinished move's remote destination copy is being undone", async () => {
    const w = await world();
    const mini = "875ece86-3e09-4c54-a108-15fafad9b31b";
    const localPath = await w.crewSaves("task-1", randomBytes(1_024));
    const file = localPath.split("/").at(-1);
    const listed = () => w.reads.filesOf("task-1").map((entry) => entry.file);

    w.tasks.placement.setComputerMove("task-1", {
      from: RUNS_ON_THIS_MAC,
      to: mini,
      by: "captain",
      at: w.clock.now,
      phase: "undoing",
    });

    expect(await w.saved.deleteNow()).toEqual({ conversations: 0, waiting: 1 });
    expect(existsSync(localPath)).toBe(false);
    expect(listed()).toEqual([file]);

    w.tasks.placement.setComputerMove("task-1", null);
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(listed()).toEqual([]);
  });

  // INA-532: if a move starts and commits while the pass is awaiting the old computer's answer,
  // the pass keeps the file's name so the next sweep deletes the unpacked copy on the new computer.
  it("keep a due attachment listed when its task moves to another computer while the pass awaits the old computer", async () => {
    const w = await world();
    const mini = "875ece86-3e09-4c54-a108-15fafad9b31b";
    const air = "2b0dc9bc-6906-445e-a6b9-684888ef2bf1";
    seedTask(w.tasks, {
      id: "task-3",
      title: "Cross mid-pass",
      status: "running",
      deviceId: mini,
    });
    const file = (await w.crewSaves("task-3", randomBytes(1_024))).split("/").at(-1);
    const listed = () => w.reads.filesOf("task-3").map((entry) => entry.file);

    const originalVisit = w.placed.visit;
    let committedMidCall = false;
    w.placed.visit = async (task, due, files) => {
      if (task === "task-3" && !committedMidCall) {
        committedMidCall = true;
        w.tasks.placement.commitComputerMove("task-3", {
          deviceId: air,
          repoDir: "",
          worktreeDir: "",
          branch: "miko/task-3",
          move: {
            from: mini,
            to: air,
            by: "captain",
            at: w.clock.now,
            phase: "retiring",
          },
          actor: "captain",
          text: "the captain moved it",
        });
        w.tasks.placement.setComputerMove("task-3", null);
      }
      return originalVisit(task, due, files);
    };
    w.placed.answers.push("unchanged", "unchanged", "unchanged");

    expect(await w.saved.deleteNow()).toEqual({ conversations: 0, waiting: 1 });
    expect(listed()).toEqual([file]);

    // Next sweep reaches the new computer and only then drops the name.
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(w.placed.calls.at(-1)).toEqual({ task: "task-3", files: [file] });
    expect(listed()).toEqual([]);
  });

  // INA-532 (review finding move-pack-outlives-name): while an unfinished move's home pack
  // still exists during undoing (even when undoing back to this Mac), keep the file's name.
  it("keep a due attachment listed while an undoing move's home move pack still exists on disk", async () => {
    const w = await world();
    const mini = "875ece86-3e09-4c54-a108-15fafad9b31b";
    seedTask(w.tasks, {
      id: "task-3",
      title: "Undoing home pack",
      status: "running",
      deviceId: mini,
    });
    const file = (await w.crewSaves("task-3", randomBytes(1_024))).split("/").at(-1);
    const listed = () => w.reads.filesOf("task-3").map((entry) => entry.file);
    const moveDir = join(w.paths.crewmatesDir, "task-3", "move");
    mkdirSync(moveDir, { recursive: true });
    writeFileSync(join(moveDir, "move-1.pack"), "packed-copy");
    w.tasks.placement.setComputerMove("task-3", {
      from: mini,
      to: RUNS_ON_THIS_MAC,
      by: "captain",
      at: w.clock.now,
      phase: "undoing",
    });
    w.placed.answers.push("unchanged", "unchanged", "unchanged");

    expect(await w.saved.deleteNow()).toEqual({ conversations: 0, waiting: 1 });
    expect(listed()).toEqual([file]);

    // Once undo removes the move folder and clears the move, the next sweep drops the name.
    const { rmSync } = await import("node:fs");
    rmSync(moveDir, { recursive: true, force: true });
    w.tasks.placement.setComputerMove("task-3", null);
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(listed()).toEqual([]);
  });

  // INA-532 (review finding hold-never-ends-and-rereads): under a retiring/undoing hold, later
  // sweeps skip re-reading cleaned conversations and re-ordering the active computer, and removing
  // the held computer from the Devices list ends the hold so the name drops cleanly.
  it("skip repeated reads and orders under a move hold, and end the hold once the other computer leaves the list", async () => {
    const w = await world();
    const mini = "875ece86-3e09-4c54-a108-15fafad9b31b";
    const air = "2b0dc9bc-6906-445e-a6b9-684888ef2bf1";
    // Local task retiring a remote source (`mini`): cleans local copy + conversation once,
    // writes no hour-0 retry, skips conversation reads on later sweeps, and drops once `mini` leaves.
    const localPath = await w.crewSaves("task-1", randomBytes(1_024));
    const localFile = localPath.split("/").at(-1);
    w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
    w.tasks.placement.setComputerMove("task-1", {
      from: mini,
      to: RUNS_ON_THIS_MAC,
      by: "captain",
      at: w.clock.now,
      phase: "retiring",
    });
    // Placed task on `air` also retiring `mini`: calls `air` once, then skips `placed` on later sweeps.
    seedTask(w.tasks, {
      id: "task-3",
      title: "Moved to air",
      status: "running",
      deviceId: air,
    });
    const placedFile = (await w.crewSaves("task-3", randomBytes(1_024))).split("/").at(-1);
    w.tasks.placement.setComputerMove("task-3", {
      from: mini,
      to: air,
      by: "captain",
      at: w.clock.now,
      phase: "retiring",
    });
    w.placed.answers.push("unchanged", "unchanged", "unchanged");

    expect(await w.saved.deleteNow()).toEqual({ conversations: 0, waiting: 2 });
    expect(existsSync(localPath)).toBe(false);
    expect(readFileSync(w.piFile, "utf8")).toContain(NOTE);
    expect(w.reads.filesOf("task-1").map((entry) => entry.file)).toEqual([localFile]);
    expect(w.reads.filesOf("task-3").map((entry) => entry.file)).toEqual([placedFile]);
    // No hour-0 retry was noted for either task, and `air` was called once.
    expect(w.reads.earliestDue("task-1", w.clock.now)).toBeUndefined();
    expect(w.reads.earliestDue("task-3", w.clock.now)).toBeUndefined();
    expect(w.placed.calls).toHaveLength(1);

    // Later sweeps while `mini` stays on the list do not re-order `air` or re-read `task-1`.
    const busySpy = vi.spyOn(w.busy, "has");
    w.clock.now += 60_000;
    await w.saved.sweep();
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(w.placed.calls).toHaveLength(1);
    expect(busySpy).not.toHaveBeenCalled();
    busySpy.mockRestore();
    expect(w.reads.filesOf("task-1").map((entry) => entry.file)).toEqual([localFile]);
    expect(w.reads.filesOf("task-3").map((entry) => entry.file)).toEqual([placedFile]);

    // Once `mini` is removed from the Devices list, the hold ends and both names leave the record.
    w.computers.delete(mini);
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(w.reads.filesOf("task-1")).toEqual([]);
    expect(w.reads.filesOf("task-3")).toEqual([]);
    expect(await w.saved.deleteNow()).toMatchObject({ waiting: 0 });
  });

  // INA-559: "When a task moved off a computer that was out of reach, a file from outside left in
  // its hand-over folder there is also deleted once it is due or the person deletes outside content."
  it("keep a due attachment listed until each computer its task moved off out of reach removed its copy, asking none twice and repeating no other work", async () => {
    const w = await world();
    const mini = "875ece86-3e09-4c54-a108-15fafad9b31b";
    const air = "2b0dc9bc-6906-445e-a6b9-684888ef2bf1";
    const path = await w.crewSaves("task-1", randomBytes(1_024));
    const file = path.split("/").at(-1);
    w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
    const head = "3f1c9a0d5be27a4460c1f6d2e8b7a95310fd42c6";
    w.tasks.placement.setAwayCopies("task-1", [
      { from: mini, head, at: w.clock.now },
      { from: air, head, at: w.clock.now },
    ]);
    const listed = () => w.reads.filesOf("task-1").map((entry) => entry.file);
    w.left.waits.set(mini, { computer: "Mac mini", until: "reach" });

    // The task's own copy and conversation go now; the answer names the computer that follows.
    expect(await w.saved.deleteNow()).toEqual({
      conversations: 0,
      waiting: 0,
      elsewhere: [{ computer: "Mac mini", conversations: 1, until: "reach" }],
    });
    expect(existsSync(path)).toBe(false);
    expect(readFileSync(w.piFile, "utf8")).toContain(NOTE);
    expect(w.left.calls).toEqual([
      { task: "task-1", computer: mini, files: [file] },
      { task: "task-1", computer: air, files: [file] },
    ]);
    expect(listed()).toEqual([file]);

    // Each later sweep asks only the one that still holds it, and reads no conversation again.
    const busy = vi.spyOn(w.busy, "has");
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(w.left.calls.slice(2)).toEqual([{ task: "task-1", computer: mini, files: [file] }]);
    expect(busy).not.toHaveBeenCalled();
    busy.mockRestore();
    expect(listed()).toEqual([file]);

    w.left.waits.delete(mini);
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(listed()).toEqual([]);
  });

  // INA-559's wait ends where nothing is left to delete: the computer left the Devices list, its
  // copy went, or the file was saved only after the move.
  it("wait on no computer that holds no copy of a due attachment, and end the wait once it leaves the list", async () => {
    const w = await world();
    const mini = "875ece86-3e09-4c54-a108-15fafad9b31b";
    const air = "2b0dc9bc-6906-445e-a6b9-684888ef2bf1";
    const head = "3f1c9a0d5be27a4460c1f6d2e8b7a95310fd42c6";
    w.left.waits.set(mini, { computer: "Mac mini", until: "reach" });
    w.left.waits.set(air, { computer: "MacBook Air", until: "reach" });
    const before = (await w.crewSaves("task-1", randomBytes(1_024))).split("/").at(-1);
    const moved = w.clock.now;
    w.tasks.placement.setAwayCopies("task-1", [
      { from: mini, head, at: moved },
      { from: air, head, at: moved, kept: { at: moved, removed: moved } },
    ]);
    w.clock.now += 60_000;
    const after = (await w.crewSaves("task-1", randomBytes(1_024))).split("/").at(-1);
    expect(after).not.toBe(before);

    w.clock.now += 31 * DAY;
    await w.saved.sweep();
    expect(w.left.calls).toEqual([{ task: "task-1", computer: mini, files: [before] }]);

    w.computers.delete(mini);
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(w.left.calls).toHaveLength(1);
    expect(w.reads.filesOf("task-1")).toEqual([]);
  });

  // INA-559, the same attachment saved again after the move: its name comes from its content, so
  // both saves share one, and each copy still goes by its own save's time.
  it("delete the copy of an attachment on a computer its task left when that copy is due, though the task saved the same attachment again", async () => {
    const w = await world();
    const mini = "875ece86-3e09-4c54-a108-15fafad9b31b";
    const head = "3f1c9a0d5be27a4460c1f6d2e8b7a95310fd42c6";
    const invoice = randomBytes(1_024);
    const path = await w.crewSaves("task-1", invoice);
    const asked = { task: "task-1", computer: mini, files: [path.split("/").at(-1)] };
    w.tasks.placement.setAwayCopies("task-1", [{ from: mini, head, at: w.clock.now }]);
    w.clock.now += 5 * DAY;
    expect(await w.crewSaves("task-1", invoice)).toBe(path);

    // Its 30 days there are over; the copy the task uses now has five more.
    w.clock.now += 26 * DAY;
    await w.saved.sweep();
    expect(w.left.calls).toEqual([asked]);
    expect(existsSync(path)).toBe(true);

    // That copy goes on its own day, and the computer that already removed its own is not asked again.
    w.clock.now += 5 * DAY;
    await w.saved.sweep();
    expect(existsSync(path)).toBe(false);
    expect(w.left.calls).toEqual([asked]);
    expect(w.reads.filesOf("task-1")).toEqual([]);
  });

  it("keep Delete's wait for a computer a task left when the task saves the same attachment again, and spare the new copy", async () => {
    const w = await world();
    const mini = "875ece86-3e09-4c54-a108-15fafad9b31b";
    const head = "3f1c9a0d5be27a4460c1f6d2e8b7a95310fd42c6";
    const invoice = randomBytes(1_024);
    const path = await w.crewSaves("task-1", invoice);
    const asked = { task: "task-1", computer: mini, files: [path.split("/").at(-1)] };
    w.tasks.placement.setAwayCopies("task-1", [{ from: mini, head, at: w.clock.now }]);
    w.left.waits.set(mini, { computer: "Mac mini", until: "reach" });
    w.clock.now += 60_000;
    await w.saved.deleteNow();
    expect(existsSync(path)).toBe(false);

    w.clock.now += 60_000;
    expect(await w.crewSaves("task-1", invoice)).toBe(path);
    w.left.waits.delete(mini);
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(w.left.calls).toEqual([asked, asked]);
    expect(existsSync(path)).toBe(true);
  });
});
