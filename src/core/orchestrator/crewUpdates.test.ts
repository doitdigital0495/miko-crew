/**
 * Work paused or saved for an update (`CrewUpdates`): the pause while the
 * computer a task runs on is updated or restarted, and the save before this
 * computer's own update, which the restart carries on once.
 * Each case drives a real CrewSupervisor through the crew harness
 * (tests/helpers/crewHarness.ts) and reads what it answers and the record.
 */
import { describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  reboot,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import type { FakeSessionOptions } from "../../../tests/helpers/fakeSession";
import { RESTART_RESUMED_WORDS } from "../tasks/recordActivity";
import { TaskService } from "../tasks/taskService";
import { type SaveThere, updatePauseLine } from "./crewUpdates";

fakeCrewTimersEachTest();

describe("CrewSupervisor", () => {
  // INF-1582 finding 5: an update's deliberate abort remains a pause, not a recovery failure.
  it("records restart recovery without a wake while an update pauses its turn", async () => {
    const crewmate = fakeCrewmate();
    const h = setup(crewmate);
    const { taskId } = await h.supervisor.intake.commission({
      title: "Update observation",
      intent: intentOf("keep working"),
    });
    await tick();
    h.tasks.placement.setDevice(taskId, "mac-mini");
    const wakesBefore = h.ops.length;
    await h.supervisor.updates.pauseForUpdate("mac-mini");
    const paused = h.supervisor.facts.crewStatus(taskId)[0]?.restart;
    expect(paused?.text).toContain("is being updated");
    crewmate.emit({ type: "turn_failed", taskId, error: "The turn was aborted for the update." });
    crewmate.emit({ type: "request_started" });
    expect(h.supervisor.facts.crewStatus(taskId)[0]?.restart).toEqual(paused);
    expect(h.ops).toHaveLength(wakesBefore);
    await h.supervisor.disposeAll();
  });

  // docs/devices.md, "Restarting": a restart's pause names it as a restart.
  it("records a pause for its computer's restart as one, on its record and its timeline", async () => {
    const crewmate = fakeCrewmate();
    const h = setup(crewmate, { restartingOf: (deviceId) => deviceId === "mac-mini" });
    const { taskId } = await h.supervisor.intake.commission({
      title: "Restart observation",
      intent: intentOf("keep working"),
    });
    await tick();
    h.tasks.placement.setDevice(taskId, "mac-mini");
    await h.supervisor.updates.pauseForUpdate("mac-mini");
    expect(h.supervisor.facts.crewStatus(taskId)[0]?.restart?.text).toContain("is being restarted");
    const notes = h.tasks
      .timeline(taskId)
      .filter((event) => event.kind === "note" && event.text?.startsWith("paused while"))
      .map((event) => event.text);
    expect(notes).toEqual([expect.stringMatching(/^paused while Miko Crew on .+ is restarted$/)]);
    await h.supervisor.disposeAll();
  });

  // INF-11644: a lane sweep while the update holds the lane - the minute's
  // sweep, or its computer's work catching up - read the computer as out of
  // reach and replaced the pause's restart record, flaking placedUpdateSave's
  // resumed-turn case under load. With this computer's own update below, a
  // bounded check over each kind of update, swept while it holds the lane.
  it.each([
    ["updated", false],
    ["restarted", true],
  ])(
    "keeps the pause for its computer being %s as the restart record through a lane sweep",
    async (_done, restarting) => {
      const crewmate = fakeCrewmate();
      const h = setup(
        crewmate,
        restarting ? { restartingOf: (deviceId) => deviceId === "mac-mini" } : {},
      );
      const { taskId } = await h.supervisor.intake.commission({
        title: "Update sweep",
        intent: intentOf("keep working"),
      });
      await tick();
      h.tasks.placement.setDevice(taskId, "mac-mini");
      await h.supervisor.updates.pauseForUpdate("mac-mini");
      const restart = () => h.supervisor.facts.crewStatus(taskId)[0]?.restart;
      const paused = restart();
      await h.supervisor.watch.sweepTaskLane(taskId, Date.now());
      expect(restart()).toEqual(paused);
      await h.supervisor.disposeAll();
    },
  );

  // INF-2245 (INF-2223's approved stop-and-resume update): this computer's
  // own update saves its crew's work, and the restart carries it on once.
  describe("saving work before this computer's update", () => {
    /**
     * A crewmate whose session stops safely, as Pi's and Claude's do: it
     * names the call it still runs, and the test either lets that call
     * finish (`stopped`, which cuts the turn) or sees the stop withdrawn.
     */
    function safelyStoppingCrewmate(options: FakeSessionOptions = {}) {
      const crewmate = fakeCrewmate(options);
      const stops: { signal?: AbortSignal; finish: () => void }[] = [];
      crewmate.stopSafely = (stop) =>
        new Promise((resolve) => {
          // No prompt is running yet: nothing to wait for, and the next is refused.
          if (!crewmate.isStreaming()) {
            resolve("stopped");
            return;
          }
          stop?.waiting?.([{ callId: "call-1", toolName: "bash" }]);
          stop?.signal?.addEventListener("abort", () => resolve("withdrawn"), { once: true });
          stops.push({
            signal: stop?.signal,
            finish: () => {
              stop?.waiting?.([]);
              resolve("stopped");
              crewmate.finishPrompt();
            },
          });
        });
      return Object.assign(crewmate, { stops });
    }

    const updateRows = (h: ReturnType<typeof setup>, taskId: string) =>
      h.inbox
        .allFor(taskId)
        .filter((row) => row.facts?.kind === "turn-resumed")
        .map((row) => row.facts);

    // INF-11644: a lane sweep while this computer's update holds the lane
    // named the task's subscription instead, replacing the stop's restart record;
    // swept while the stop waits on the turn's call and again once it was cut.
    it("keeps the stop for this computer's update as the restart record through lane sweeps", async () => {
      const crewmate = safelyStoppingCrewmate();
      const h = setup(crewmate);
      const { taskId } = await h.supervisor.intake.commission({
        title: "Release notes",
        intent: intentOf("write the notes"),
      });
      await tick();
      const saving = h.supervisor.updates.saveForUpdate();
      const restart = () => h.supervisor.facts.crewStatus(taskId)[0]?.restart;
      const stopped = restart();
      await h.supervisor.watch.sweepTaskLane(taskId, Date.now());
      expect(restart()).toEqual(stopped);
      crewmate.stops[0]?.finish();
      expect(await saving).toBe("saved");
      await h.supervisor.watch.sweepTaskLane(taskId, Date.now());
      expect(restart()).toEqual(stopped);
      await h.supervisor.disposeAll();
    });

    it("waits for the running call, holds new words, and carries the turn on after the restart", async () => {
      let now = 1000;
      const crewmate = safelyStoppingCrewmate();
      const h = setup(crewmate, { now: () => now });
      const { taskId } = await h.supervisor.intake.commission({
        title: "Release notes",
        intent: intentOf("write the notes"),
      });
      await tick();
      expect(crewmate.promptCalls).toHaveLength(1);
      const waiting: string[][] = [];
      const saving = h.supervisor.updates.saveForUpdate({
        waiting: (tasks) => waiting.push(tasks),
      });
      expect(waiting.at(-1)).toEqual(["Release notes"]);
      // The captain's words while it saves wait on the lane, never steered in.
      expect(
        await h.supervisor.steer.steerCrewmate(taskId, "Mention the new keys too", "captain"),
      ).toBe("recorded-held");
      expect(crewmate.steer).not.toHaveBeenCalled();
      let saved = false;
      void saving.then(() => {
        saved = true;
      });
      await tick();
      expect(saved).toBe(false);
      // The call it ran finishes, and only then is the turn cut.
      crewmate.stops[0]?.finish();
      expect(await saving).toBe("saved");
      expect(waiting.at(-1)).toEqual([]);
      expect(updateRows(h, taskId)).toEqual([{ kind: "turn-resumed", stopped: "update" }]);
      expect(h.supervisor.updates.resumingAfterUpdate()).toEqual(["Release notes"]);
      // INF-3060 finding 6: this computer's own update names no computer,
      // so the feed's one line says so instead of "on undefined".
      await tick();
      const paused = h.events.flatMap((event) =>
        event.type === "firstmate_note" && event.text.startsWith("Release notes paused")
          ? [event.text]
          : [],
      );
      expect(paused).toEqual([updatePauseLine("Release notes", undefined)]);
      expect(paused[0]).not.toContain("undefined");
      // A second ask for the same update joins the first.
      expect(await h.supervisor.updates.saveForUpdate()).toBe("saved");
      expect(crewmate.stops).toHaveLength(1);

      await h.supervisor.disposeAll();
      h.inbox.holds.resetInFlight();
      const resumed = fakeCrewmate();
      const fresh = reboot(
        h,
        vi.fn(async () => resumed),
        {
          tasks: new TaskService({ db: h.db, repos: h.repos, strict: true, now: () => now }),
          now: () => now,
        },
      );
      now += 100_000;
      await fresh.watch.sweepInbox(now);
      await tick();
      // One turn carries it on, with why it stopped before the words that waited.
      expect(resumed.promptCalls).toHaveLength(1);
      const served = resumed.promptCalls[0] ?? "";
      expect(served).toContain("while Miko Crew was updated");
      expect(served).toContain("Mention the new keys too");
      expect(served.indexOf("while Miko Crew was updated")).toBeLessThan(
        served.indexOf("Mention the new keys too"),
      );
      await fresh.disposeAll();
    });

    it("lets the turn go on with Update later and steers in what waited", async () => {
      const crewmate = safelyStoppingCrewmate();
      const h = setup(crewmate);
      const { taskId } = await h.supervisor.intake.commission({
        title: "Release notes",
        intent: intentOf("write the notes"),
      });
      await tick();
      const later = new AbortController();
      const saving = h.supervisor.updates.saveForUpdate({ signal: later.signal });
      await h.supervisor.steer.steerCrewmate(taskId, "Mention the new keys too", "captain");
      later.abort();
      expect(await saving).toBe("withdrawn");
      await tick();
      // Nothing was cut: the turn runs on, and nothing carries it on later.
      expect(crewmate.isStreaming()).toBe(true);
      expect(updateRows(h, taskId)).toEqual([]);
      expect(h.supervisor.updates.resumingAfterUpdate()).toEqual([]);
      expect(crewmate.steer).toHaveBeenCalledTimes(1);
      expect(crewmate.steer.mock.calls[0]?.[0]).toContain("Mention the new keys too");
      await h.supervisor.disposeAll();
    });

    it("leaves an idle task as it was and starts nothing until the update is let go", async () => {
      const crewmate = safelyStoppingCrewmate();
      const h = setup(crewmate);
      const { taskId } = await h.supervisor.intake.commission({
        title: "Release notes",
        intent: intentOf("write the notes"),
      });
      await tick();
      crewmate.finishPrompt();
      await tick();
      expect(await h.supervisor.updates.saveForUpdate()).toBe("saved");
      // Already idle: no stop, no row that would wake it after the restart.
      expect(crewmate.stops).toEqual([]);
      expect(updateRows(h, taskId)).toEqual([]);
      await h.supervisor.steer.steerCrewmate(taskId, "One more paragraph", "captain");
      await tick();
      expect(crewmate.promptCalls).toHaveLength(1);
      // The update did not replace the copy: what waited goes now.
      h.supervisor.updates.releaseUpdate();
      await tick();
      expect(crewmate.promptCalls).toHaveLength(2);
      expect(crewmate.promptCalls[1]).toContain("One more paragraph");
      await h.supervisor.disposeAll();
    });

    // From review: a turn a crewmate carries on by itself after the
    // update stopped its earlier one stops too, and the save waits for it.
    it("stops a turn a crewmate carries on by itself after its earlier turn stopped, and waits for it before the copy is replaced", async () => {
      const notes = safelyStoppingCrewmate();
      const keys = safelyStoppingCrewmate();
      const h = setup(notes, { crewmates: [keys] });
      await h.supervisor.intake.commission({
        title: "Release notes",
        intent: intentOf("write the notes"),
      });
      await tick();
      const second = await h.supervisor.intake.commission({
        title: "Key list",
        intent: intentOf("list the keys"),
      });
      await tick();
      let saved = false;
      const saving = h.supervisor.updates.saveForUpdate();
      void saving.then(() => {
        saved = true;
      });
      // The key list's call finishes and its turn stops; its client then goes on by itself.
      keys.stops[0]?.finish();
      await tick();
      keys.emit({ type: "continuation_started" });
      await tick();
      // The release notes' turn stops too, and the save still waits for the later turn.
      notes.stops[0]?.finish();
      await tick();
      expect(saved).toBe(false);
      keys.emit({ type: "continuation_ended" });
      expect(await saving).toBe("saved");
      // One row carries the key list on after the restart, for both its turns.
      expect(updateRows(h, second.taskId)).toEqual([{ kind: "turn-resumed", stopped: "update" }]);
      // Both resume after the restart, in no order of their own.
      expect(h.supervisor.updates.resumingAfterUpdate().sort()).toEqual([
        "Key list",
        "Release notes",
      ]);
      await h.supervisor.disposeAll();
    });

    // The same review: a computer that runs work stops such a turn there,
    // and this Mac holds it as the update's, carried on by the same row.
    it("holds a turn a crewmate carries on by itself on a computer whose update stopped its earlier turn", async () => {
      const crewmate = fakeCrewmate();
      const h = setup(crewmate);
      const { taskId } = await h.supervisor.intake.commission({
        title: "Release notes",
        intent: intentOf("write the notes"),
      });
      await tick();
      h.tasks.placement.setDevice(taskId, "mac-mini");
      let save = () => {};
      const there: SaveThere = {
        save: () =>
          new Promise((resolve) => {
            save = () => resolve({ stopped: [taskId] });
          }),
        release: async () => ({ stopped: [taskId], withdrawn: [] }),
      };
      const wakes = h.ops.length;
      const saving = h.supervisor.updates.pauseForUpdate("mac-mini", { there });
      // The computer stops the turn there, then the one its client carries on by itself.
      crewmate.failPrompt("The turn was stopped for the update.");
      await tick();
      crewmate.emit({ type: "continuation_started" });
      await tick();
      crewmate.emit({
        type: "continuation_ended",
        error: "The turn was stopped for the update.",
      });
      await tick();
      save();
      expect(await saving).toBe("saved");
      // Both ends were the update's pause: nothing failed, nobody was woken, one row carries it on.
      expect(h.tasks.timeline(taskId).some((event) => event.kind === "failed")).toBe(false);
      expect(h.ops).toHaveLength(wakes);
      expect(updateRows(h, taskId)).toEqual([
        { kind: "turn-resumed", stopped: "update", computer: "mac-mini" },
      ]);
      await h.supervisor.disposeAll();
    });

    // This Mac lost the update while a call there still ran. On its return
    // the computer's let-go names that stop withdrawn, or names nothing
    // when the drop took the save before it arrived there.
    it.each([
      ["that stop withdrawn", true],
      ["no save there", false],
    ])(
      "takes back a held turn's pause and row when a computer that lost its update comes back with %s",
      async (_case, withdrawn) => {
        const crewmate = fakeCrewmate();
        const h = setup(crewmate);
        const { taskId } = await h.supervisor.intake.commission({
          title: "Release notes",
          intent: intentOf("write the notes"),
        });
        await tick();
        h.tasks.placement.setDevice(taskId, "mac-mini");
        // The computer drops while it saves and stays away past the update's wait.
        const away: SaveThere = {
          save: async () => {
            throw new Error("That computer is out of reach.");
          },
          release: async () => undefined,
        };
        await expect(
          h.supervisor.updates.pauseForUpdate("mac-mini", { there: away }),
        ).rejects.toThrow();
        h.supervisor.updates.resumeAfterUpdate("mac-mini");
        await tick();
        expect(updateRows(h, taskId)).toHaveLength(1);
        // Back in reach with its call still running: its let-go stopped nothing.
        await h.supervisor.updates.letGoReturned("mac-mini", {
          save: async () => ({ stopped: [] }),
          release: async () => ({ stopped: [], withdrawn: withdrawn ? [taskId] : [] }),
        });
        expect(updateRows(h, taskId)).toEqual([]);
        // The same turn ends with its own words, and nothing carries it on.
        crewmate.emit({ type: "assistant_delta", taskId, text: "Wrote the notes." });
        crewmate.finishPrompt();
        await tick();
        expect(h.tasks.get(taskId)?.outcome).toBe("Wrote the notes.");
        expect(crewmate.promptCalls).toHaveLength(1);
        await h.supervisor.disposeAll();
      },
    );

    // Review INF-8024: the let-go a computer's return asks for speaks only for
    // the rows and restart record there were when it was asked; a turn Update
    // now cut while that answer was on its way keeps its carry-on row and the
    // newer update's restart record, whether its cut turn ends before or after the answer.
    it.each([
      ["after", false],
      ["before", true],
    ])(
      "keeps the row and restart record of a turn Update now cut while a returning computer's let-go was answered, the cut turn ending %s the answer",
      async (_when, endsFirst) => {
        const crewmate = fakeCrewmate();
        const h = setup(crewmate);
        const { taskId } = await h.supervisor.intake.commission({
          title: "Release notes",
          intent: intentOf("write the notes"),
        });
        await tick();
        h.tasks.placement.setDevice(taskId, "mac-mini");
        let answer = () => {};
        const answered = new Promise<void>((resolve) => {
          answer = resolve;
        });
        const returned = h.supervisor.updates.letGoReturned("mac-mini", {
          save: async () => ({ stopped: [] }),
          release: async () => {
            await answered;
            return { stopped: [], withdrawn: [taskId] };
          },
        });
        await h.supervisor.updates.pauseForUpdate("mac-mini");
        const cutRow = [{ kind: "turn-resumed", stopped: "update", computer: "mac-mini" }];
        expect(updateRows(h, taskId)).toEqual(cutRow);
        if (endsFirst) {
          crewmate.finishPrompt();
          await tick();
        }
        answer();
        await returned;
        expect(updateRows(h, taskId)).toEqual(cutRow);
        expect(h.supervisor.facts.crewStatus(taskId)[0]?.restart?.text).toContain(
          "is being updated",
        );
        // The cut turn ends as its pause, and the carried-on request starts: the
        // record of that newer update says it resumed.
        if (!endsFirst) {
          crewmate.finishPrompt();
          await tick();
        }
        crewmate.emit({ type: "request_started" });
        expect(h.supervisor.facts.crewStatus(taskId)[0]?.restart?.text).toBe(RESTART_RESUMED_WORDS);
        await h.supervisor.disposeAll();
      },
    );

    it("sends a turn's words again when the update holds it before its model takes it", async () => {
      const crewmate = safelyStoppingCrewmate();
      const h = setup(crewmate);
      const { taskId } = await h.supervisor.intake.commission({
        title: "Release notes",
        intent: intentOf("write the notes"),
      });
      await tick();
      crewmate.finishPrompt();
      await tick();
      // Its next turn has begun and not reached its model when the save begins.
      let saving: Promise<string> | undefined;
      const setActivity = h.tasks.turns.setActivity.bind(h.tasks.turns);
      vi.spyOn(h.tasks.turns, "setActivity").mockImplementation((...args) => {
        const result = setActivity(...args);
        if (args[0] === taskId && args[1] === "running" && !saving)
          saving = h.supervisor.updates.saveForUpdate();
        return result;
      });
      await h.supervisor.steer.steerCrewmate(taskId, "One more paragraph", "captain");
      await tick();
      expect(saving).toBeDefined();
      expect(await saving).toBe("saved");
      await tick();
      expect(crewmate.promptCalls).toHaveLength(1);
      expect(updateRows(h, taskId)).toEqual([]);
      expect(h.inbox.allFor(taskId).map((row) => [row.text, row.deliveredAt])).toEqual([
        [expect.stringContaining("One more paragraph"), null],
      ]);
      h.supervisor.updates.releaseUpdate();
      await tick();
      expect(crewmate.promptCalls).toHaveLength(2);
      expect(crewmate.promptCalls[1]).toContain("One more paragraph");
      await h.supervisor.disposeAll();
    });
  });
});
